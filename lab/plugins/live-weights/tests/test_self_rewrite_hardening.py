"""Regression tests for the Self-Rewriting addon ported onto the hardened live-weights engine.

CPU-only and model-free: the FakeEngine demo bank of `server/live_weights_api.py` with synthetic
EXL3 blocks, no weights loaded, no server started. They pin what the port had to change in the
addon as delivered (see reports/engine-report.md, the self-rewrite section):

  * a run holds the session lock and the engine's generation lock for its WHOLE duration
    (the addon generated and swapped weights outside the lock, like the old compare/sweep)
  * a no-op `clip_outliers` leaves no backup and no timeline record
  * `ablate_direction` / `clip_outliers` refuse non-finite or out-of-range arguments
  * run overrides are validated like a saved recipe (the addon merged them unchecked)
  * recipe links must be http(s) URLs (the dashboard renders them as hrefs)
  * the self-rewrite routes are known to `_route_known`, and a busy lock is a TimeoutError
  * the probe says what it is (a weight-conditioned proxy) and clamps its inputs
  * the recipe store honours TANDEM_LIVE_WEIGHTS_RECIPES
"""

from __future__ import annotations

import threading

import pytest
import torch

from tandem_lab_plugin_live_weights.live_weights import LiveWeightsSession
from tandem_lab_plugin_live_weights.self_rewrite import (
    MAX_EVAL_GENERATIONS,
    SelfRewriteEngine,
    _validate_recipe,
)
from _shim import live_weights_api
from server.fake_engine import FakeEngine

Q = "layers.0.self_attn.o_proj"
DT = "layers.0.linear_attn.dt_bias"


class StrictGate:
    """A NON-reentrant generation lock: a second acquire while held is a bug, not a nesting."""

    def __init__(self):
        self.held = False
        self.acquires = 0
        self.releases = 0
        self.max_depth = 0
        self.depth = 0

    def acquire(self, blocking: bool = True, timeout: float = -1) -> bool:
        if self.held:
            raise AssertionError("the gate was acquired twice (nested or concurrent)")
        self.held = True
        self.acquires += 1
        self.depth = 1
        self.max_depth = max(self.max_depth, 1)
        return True

    def release(self) -> None:
        assert self.held, "release without acquire"
        self.held = False
        self.releases += 1
        self.depth = 0


class BusyGate:
    """A generation lock another holder (a chat) keeps: acquire returns False at once."""

    def acquire(self, blocking: bool = True, timeout: float = -1) -> bool:
        return False

    def release(self) -> None:
        raise AssertionError("released a lock nobody took")


def _make(tmp_path, gate=None):
    eng = FakeEngine()
    eng.W = live_weights_api._make_demo_exl3_weights()
    sess = LiveWeightsSession(eng, model_name="demo-exl3", patch_dir=tmp_path / "patches", gate=gate)
    sr = SelfRewriteEngine(sess, recipes_dir=tmp_path / "recipes")
    return eng, sess, sr


def test_a_run_holds_the_generation_lock_for_its_whole_duration(tmp_path):
    gate = StrictGate()
    _, sess, sr = _make(tmp_path, gate)
    seen: list[dict] = []

    def runner(prompt: str) -> dict:
        # every generation runs under the lock, and so does every weight swap around it
        seen.append({"gate": gate.held, "modified": len(sess._backups)})
        return {"text": "Wait let me double check... wait let me think again...", "tokens": 96}

    run = sr.run_recipe("gdn_dt_bias_loop_fix", runner)
    assert run["verdict"] == "withdrawn"            # a flat runner never passes the gate
    assert seen and all(s["gate"] for s in seen), "a generation ran without the generation lock"
    assert gate.acquires == 1 and gate.releases == 1, "one outer acquisition for the whole run"
    assert not gate.held
    assert len(sess._backups) == 0                   # auto-withdrew back to the baseline


def test_a_busy_lock_refuses_before_anything_changes(tmp_path):
    _, sess, sr = _make(tmp_path, BusyGate())             # a chat holds the engine
    calls: list[str] = []

    def runner(prompt: str) -> dict:
        calls.append(prompt)
        return {"text": "x", "tokens": 1}

    with pytest.raises(TimeoutError):
        sr.run_recipe("gdn_dt_bias_loop_fix", runner)
    assert calls == [] and len(sess._backups) == 0


def test_a_concurrent_weights_request_waits_for_a_run(tmp_path):
    """The run holds the session lock too: another weights call (a diff) blocks until it ends."""
    gate = StrictGate()
    _, sess, sr = _make(tmp_path, gate)
    started = threading.Event()
    release = threading.Event()
    outcome: list[str] = []

    def runner(prompt: str) -> dict:
        started.set()
        release.wait(5)
        return {"text": "Constant answer.", "tokens": 4}

    t = threading.Thread(target=lambda: sr.run_recipe(
        "gdn_dt_bias_loop_fix", runner, overrides={"target": {"tensor_patterns": ["*dt_bias*"]}}))
    t.start()
    assert started.wait(5)

    def other():
        sess.diff()
        outcome.append("done")

    t2 = threading.Thread(target=other)
    t2.start()
    t2.join(0.3)
    assert outcome == [], "a weights read ran beside the run (the session lock was not held)"
    release.set()
    t.join(120)
    t2.join(120)
    assert not t.is_alive() and not t2.is_alive()
    assert outcome == ["done"] and not gate.held


def test_clip_outliers_noop_leaves_no_backup_and_no_timeline_record(tmp_path):
    _, sess, _ = _make(tmp_path)
    before = sess.status()["timeline_count"]
    res = sess.clip_outliers(Q, sigma=1000.0)        # nothing is above 1000 sigma
    assert res["ok"] is True and res["clipped"] == 0
    assert len(sess._backups) == 0
    assert sess.status()["timeline_count"] == before
    assert sess.diff()["modified_count"] == 0


def test_clip_outliers_and_ablate_direction_validate_their_arguments(tmp_path):
    _, sess, _ = _make(tmp_path)
    u = torch.ones(128)
    for bad in (float("nan"), float("inf"), 5.0, -5.0):
        with pytest.raises(ValueError):
            sess.ablate_direction(Q, u, alpha=bad)
    for bad in (0.0, -1.0, float("nan"), 1001.0):
        with pytest.raises(ValueError):
            sess.clip_outliers(Q, sigma=bad)
    with pytest.raises(ValueError):
        sess.clip_outliers(Q, sigma=3.0, max_abs=0.0)
    with pytest.raises(ValueError):
        sess.ablate_direction(Q, torch.ones(7), alpha=0.1)      # wrong direction length
    with pytest.raises(ValueError):
        sess.ablate_direction(Q, torch.zeros(128), alpha=0.1)   # zero direction
    assert len(sess._backups) == 0


def test_run_overrides_are_validated_like_a_saved_recipe(tmp_path):
    _, sess, sr = _make(tmp_path)
    calls: list[str] = []

    def runner(prompt: str) -> dict:
        calls.append(prompt)
        return {"text": "x", "tokens": 1}

    # an override that would lift the token cap and the example count past the bounds
    with pytest.raises(ValueError):
        sr.run_recipe("gdn_dt_bias_loop_fix", runner, overrides={"gate": {"max_tokens": 10 ** 9}})
    with pytest.raises(ValueError):
        sr.run_recipe("gdn_dt_bias_loop_fix", runner,
                      overrides={"operation": {"values": [0.1] * 50}})
    with pytest.raises(ValueError):
        sr.run_recipe("gdn_dt_bias_loop_fix", runner,
                      overrides={"signal": {"max_examples": 10 ** 6}})
    assert calls == [], "an invalid override reached the generator"
    # a valid override is applied
    run = sr.run_recipe("gdn_dt_bias_loop_fix", runner, overrides={"operation": {"values": [0.5]}})
    assert [c["value"] for c in run["candidates"]] == [0.5]


def test_a_run_that_would_generate_too_often_is_refused(tmp_path):
    _, sess, sr = _make(tmp_path)
    calls: list[str] = []

    def runner(prompt: str) -> dict:
        calls.append(prompt)
        return {"text": "x", "tokens": 1}

    big = [{"prompt": f"p{i}", "response": "r", "outcome": "manual_good"} for i in range(64)]
    with pytest.raises(ValueError, match="cap"):
        sr.run_recipe("gdn_dt_bias_loop_fix", runner, custom_samples=big,
                      overrides={"signal": {"max_examples": 64}, "operation": {"values": [0.1, 0.2, 0.3]}})
    assert calls == []
    assert MAX_EVAL_GENERATIONS == 96
    # custom samples are checked too
    with pytest.raises(ValueError):
        sr.run_recipe("gdn_dt_bias_loop_fix", runner, custom_samples=[{"response": "no prompt"}])


def test_recipe_links_must_be_http_urls_and_fields_are_bounded():
    base = {
        "id": "custom_1", "name": "Custom", "operation": {"kind": "scale_svh", "values": [0.9]},
    }
    clean = _validate_recipe(base)
    assert clean["paper_url"] == "" and clean["reference_url"] == ""
    with pytest.raises(ValueError):
        _validate_recipe({**base, "paper_url": "javascript:alert(1)"})
    with pytest.raises(ValueError):
        _validate_recipe({**base, "reference_url": "data:text/html,<script>1</script>"})
    assert _validate_recipe({**base, "paper_url": "https://example.org/p"})["paper_url"].startswith("https://")
    with pytest.raises(ValueError):
        _validate_recipe({**base, "operation": {"kind": "scale_svh", "values": [True]}})
    with pytest.raises(ValueError):
        _validate_recipe({**base, "operation": {"kind": "scale_svh", "values": [float("nan")]}})
    with pytest.raises(ValueError):
        _validate_recipe({**base, "target": {"tensor_patterns": ["x" * 200]}})
    with pytest.raises(ValueError):
        _validate_recipe({**base, "target": {"tensor_patterns": ["*o_proj*"], "layer_min": 5, "layer_max": 2}})
    with pytest.raises(ValueError):
        _validate_recipe({**base, "name": "n" * 200})


def test_the_probe_says_it_is_a_proxy_and_clamps_its_inputs(tmp_path):
    _, _, sr = _make(tmp_path)
    res = sr.read_hidden_states(["good " * 5000] * 200, ["bad"] * 200)
    assert res["method"] == "weight_conditioned_proxy" and "not the model's hidden states" in res["note"]
    assert res["good_count"] == 64 and res["bad_count"] == 64
    assert "_directions" in res                            # internal, stripped by the API
    # the direction is a hash-seeded unit vector through the layer's output matrix, deterministic
    a = sr.read_hidden_states(["g"], ["b"])["layers"][0]
    b = sr.read_hidden_states(["g"], ["b"])["layers"][0]
    assert a == b


def test_self_rewrite_routes_are_known_and_the_api_answers(tmp_path):
    state = {"engine": FakeEngine(), "tok": object(), "model": "demo-exl3"}
    sess = live_weights_api.get_session(state)
    sess.patch_dir = tmp_path / "patches"
    sr = live_weights_api.get_self_rewrite(state)
    sr.recipes.recipes_dir = tmp_path / "recipes"
    assert live_weights_api.get_self_rewrite(state) is sr      # one engine per session

    st, body = live_weights_api.handle(state, "GET", ["self-rewrite", "status"],
                                       "/v1/engine/weights/self-rewrite/status", {})
    assert st == 200 and body["probe_method"] == "weight_conditioned_proxy"
    assert body["max_eval_generations"] == MAX_EVAL_GENERATIONS
    st, body = live_weights_api.handle(state, "GET", ["self-rewrite", "recipes"],
                                       "/v1/engine/weights/self-rewrite/recipes", {})
    assert st == 200 and len(body["recipes"]) == 4
    assert all(r["paper_url"].startswith("https://") for r in body["recipes"])
    # an unknown sub-route is still a 404, and a recipe id with a path is refused
    with pytest.raises(Exception) as exc:
        live_weights_api.handle(state, "GET", ["self-rewrite", "nope"],
                                "/v1/engine/weights/self-rewrite/nope", {})
    assert getattr(exc.value, "status", None) == 404
    with pytest.raises(Exception) as exc:
        live_weights_api.handle(state, "GET", ["self-rewrite", "recipes", "..%2F..%2Fetc"],
                                "/v1/engine/weights/self-rewrite/recipes/..%2F..%2Fetc", {})
    assert getattr(exc.value, "status", None) in (400, 404)


def test_other_output_projection_names_run_and_a_layer_without_2d_weights_is_a_clean_400(tmp_path):
    """NemoChonk names its output projections smqa_wo / gdp_wo / moe_down / dense_w2 /
    shared_w2. The proxy and the recipes match by family-neutral hints, and the rank-1 ablation
    uses each tensor's own direction; a model whose layers have no 2-D weight at all is a clear
    ValueError (-> 400), never a 500."""
    from types import SimpleNamespace

    from tools.exl3_linear import EXL3Block
    from tandem_lab_plugin_live_weights.live_weights import encode_trellis

    def blk(seed):
        g = torch.Generator(device="cpu").manual_seed(seed)
        wi = torch.randn((128, 128), generator=g) * 0.45
        t = encode_trellis(wi, 4, beam=8, passes=1)
        return EXL3Block(t, torch.full((128,), 0.1, dtype=torch.float16),
                         torch.full((128,), 0.1, dtype=torch.float16))

    eng = SimpleNamespace(W={"layers.0.smqa_wo": blk(1), "layers.0.moe_down": blk(2),
                             "layers.1.gdp_wo": blk(3)})
    sess = LiveWeightsSession(eng, model_name="nemochonk-like", patch_dir=tmp_path / "patches")
    sr = SelfRewriteEngine(sess, recipes_dir=tmp_path / "recipes")
    probe = sr.read_hidden_states(["good"], ["bad"])
    assert [r["layer"] for r in probe["layers"]] and all("representative" in r for r in probe["layers"])
    dirs = sr._tensor_directions(["good"], ["bad"], ["layers.0.smqa_wo", "layers.0.moe_down"])
    assert set(dirs) == {"layers.0.smqa_wo", "layers.0.moe_down"}
    assert all(u.numel() == 128 for u in dirs.values())

    run = sr.run_recipe("contrastive_direction_ablation", lambda p: {"text": "x", "tokens": 1})
    assert run["verdict"] in ("accepted", "withdrawn", "dry_run_pass", "dry_run_fail")
    assert run["targets"] and all(t.startswith("layers.") for t in run["targets"])
    assert len(sess._backups) == 0                      # a flat runner never passes the gate
    run = sr.run_recipe("outlier_row_repair", lambda p: {"text": "x", "tokens": 1})
    assert run["targets"]

    # a model whose layers hold only 1-D tensors: a clear 400, not a crash
    thin = SimpleNamespace(W={"layers.0.dt_bias": torch.randn(16) * 0.1,
                              "layers.1.dt_bias": torch.randn(16) * 0.1})
    sess2 = LiveWeightsSession(thin, model_name="thin", patch_dir=tmp_path / "patches2")
    sr2 = SelfRewriteEngine(sess2, recipes_dir=tmp_path / "recipes2")
    with pytest.raises(ValueError, match="no 2-D weight"):
        sr2.read_hidden_states(["good"], ["bad"])
    state = {"engine": thin, "tok": object(), "model": "thin"}
    live_weights_api.get_session(state).patch_dir = tmp_path / "patches3"
    live_weights_api.get_self_rewrite(state).recipes.recipes_dir = tmp_path / "recipes3"
    with pytest.raises(Exception) as exc:
        live_weights_api.handle(state, "POST", ["self-rewrite", "run"],
                                "/v1/engine/weights/self-rewrite/run",
                                {"recipe_id": "contrastive_direction_ablation", "dry_run": True})
    assert getattr(exc.value, "status", None) == 400


def test_the_dt_bias_recipe_touches_dt_bias_only(tmp_path):
    """A pattern list is an OR: the recipe's `*self_attn.o_proj*` also matched every output
    projection, so a run re-encoded dozens of large 2-D tensors on the CPU (observed live: one run
    spent 12+ minutes at 100 % CPU and never finished). dt_bias-only patterns plus the
    family-neutral fallback give the same behaviour without that cost."""
    from types import SimpleNamespace

    W = {"layers.0.gdp_dt_bias": torch.randn(128) * 0.1,
         "layers.0.smqa_wo": torch.randn(128, 128) * 0.05,
         "layers.1.gdp_dt_bias": torch.randn(128) * 0.1,
         "layers.1.moe_down": torch.randn(128, 128) * 0.05}
    sess = LiveWeightsSession(SimpleNamespace(W=W), model_name="nemochonk-like", patch_dir=tmp_path / "patches")
    sr = SelfRewriteEngine(sess, recipes_dir=tmp_path / "recipes")
    gdn = sr.recipes.get_recipe("gdn_dt_bias_loop_fix")
    assert sr._resolve_targets(gdn) == ["layers.0.gdp_dt_bias", "layers.1.gdp_dt_bias"]
    # a model without any dt_bias: the fallback still finds the output projections
    W2 = {"layers.0.smqa_wo": torch.randn(128, 128) * 0.05, "layers.1.moe_down": torch.randn(128, 128) * 0.05}
    sess2 = LiveWeightsSession(SimpleNamespace(W=W2), model_name="no-bias", patch_dir=tmp_path / "patches2")
    sr2 = SelfRewriteEngine(sess2, recipes_dir=tmp_path / "recipes2")
    assert sr2._resolve_targets(sr2.recipes.get_recipe("gdn_dt_bias_loop_fix")) == ["layers.0.smqa_wo", "layers.1.moe_down"]


def test_layer_bounds_exclude_layer_less_tensors(tmp_path):
    """Review finding: `_resolve_targets` applied layer_min/layer_max only when the entry had a
    layer, so `mtp.moe_down` slipped through a recipe bounded to one layer and a real run would
    have edited the MTP head. With bounds (or probe layers) a layer-less tensor is never a target;
    the output-projection fallback respects the bounds too."""
    from types import SimpleNamespace

    W = {
        "layers.3.moe_down": torch.randn(128, 128) * 0.05,
        "layers.7.moe_down": torch.randn(128, 128) * 0.05,
        "mtp.moe_down": torch.randn(128, 128) * 0.05,
        "layers.3.smqa_wo": torch.randn(128, 128) * 0.05,
        "layers.3.mlp.down_proj": torch.randn(128, 128) * 0.05,
        "mtp.mlp.down_proj": torch.randn(128, 128) * 0.05,
    }
    sess = LiveWeightsSession(SimpleNamespace(W=W), model_name="bounds", patch_dir=tmp_path / "patches")
    sr = SelfRewriteEngine(sess, recipes_dir=tmp_path / "recipes")

    def recipe(**target):
        base = {"id": "c1", "name": "C", "operation": {"kind": "shift_dense", "values": [0.001]},
                "target": {"tensor_patterns": ["*moe_down*"], "layer_min": 0, "layer_max": None,
                           "fallback_to_output_proj": True}}
        base["target"].update(target)
        return _validate_recipe(base)

    assert sr._resolve_targets(recipe()) == ["layers.3.moe_down", "layers.7.moe_down", "mtp.moe_down"]
    assert sr._resolve_targets(recipe(layer_min=3, layer_max=3)) == ["layers.3.moe_down"]
    assert sr._resolve_targets(recipe(layer_min=7)) == ["layers.7.moe_down"]
    assert sr._resolve_targets(recipe(), preferred_layers=[7]) == ["layers.7.moe_down"]
    # the fallback (no pattern match) respects the bounds, never picks a layer-less tensor, and
    # uses the family-neutral output-projection names (down_proj, moe_down, smqa_wo, ...)
    only_wo = recipe(tensor_patterns=["*nothing*"], layer_min=3, layer_max=3)
    assert sr._resolve_targets(only_wo) == ["layers.3.mlp.down_proj", "layers.3.moe_down",
                                            "layers.3.smqa_wo"]


def test_the_recipe_store_honours_the_renamed_environment(monkeypatch, tmp_path):
    from tandem_lab_plugin_live_weights.self_rewrite import RecipeStore, WorkloadBuffer

    monkeypatch.setenv("TANDEM_LIVE_WEIGHTS_RECIPES", str(tmp_path / "tandem"))
    monkeypatch.setenv("QWEN38_LIVE_WEIGHTS_RECIPES", str(tmp_path / "legacy"))
    assert RecipeStore().recipes_dir == tmp_path / "tandem"
    monkeypatch.delenv("TANDEM_LIVE_WEIGHTS_RECIPES")
    assert RecipeStore().recipes_dir == tmp_path / "legacy"
    # capture is opt-in under either name, off by default
    assert WorkloadBuffer().enabled is False
    monkeypatch.setenv("TANDEM_LIVE_WEIGHTS_CAPTURE", "1")
    assert WorkloadBuffer().enabled is True
    monkeypatch.delenv("TANDEM_LIVE_WEIGHTS_CAPTURE")
    monkeypatch.setenv("QWEN38_LIVE_WEIGHTS_CAPTURE", "1")
    assert WorkloadBuffer().enabled is True
