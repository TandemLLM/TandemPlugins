"""Tests for EXL3 Self-Rewriting engine, declarative Recipes, workload ring buffer, and HTTP API."""

from __future__ import annotations

import pytest
import torch

from tandem_lab_plugin_live_weights.live_weights import LiveWeightsSession
from tandem_lab_plugin_live_weights.self_rewrite import (
    BUILTIN_RECIPES,
    PAPER_URL,
    PROJECT_URL,
    RecipeStore,
    SelfRewriteEngine,
    WorkloadBuffer,
    is_blocked_tensor,
)
from _shim import live_weights_api
from server.fake_engine import FakeEngine


def _make_session(tmp_path):
    eng = FakeEngine()
    eng.W = live_weights_api._make_demo_exl3_weights()
    sess = LiveWeightsSession(eng, model_name="demo-qwen35-exl3", patch_dir=tmp_path / "patches")
    sr = SelfRewriteEngine(sess, recipes_dir=tmp_path / "recipes")
    return eng, sess, sr


def test_blocked_tensor_safety_rails():
    assert is_blocked_tensor("embed_tokens.weight")
    assert is_blocked_tensor("model.embed_tokens.weight")
    assert is_blocked_tensor("norm.weight")
    assert is_blocked_tensor("model.norm.weight")
    assert is_blocked_tensor("lm_head")
    assert is_blocked_tensor("lm_head.weight")
    # Layer norms & layer projections are allowed
    assert not is_blocked_tensor("layers.0.input_layernorm.weight")
    assert not is_blocked_tensor("layers.0.self_attn.o_proj")
    assert not is_blocked_tensor("layers.0.linear_attn.dt_bias")


def test_ablate_direction_and_restore(tmp_path):
    _, sess, _ = _make_session(tmp_path)
    name = "layers.0.self_attn.o_proj"
    orig = sess._read_matrix(sess.entries[name]).clone()
    u = torch.randn(orig.shape[0])
    u = u / u.norm()
    proj_before = float((u @ orig).norm().item())

    res = sess.ablate_direction(name, u, alpha=0.5, beam=8)
    assert res["ok"]
    assert res["edit"]["op"] == "ablate_direction"
    after = sess._read_matrix(sess.entries[name])
    proj_after = float((u @ after).norm().item())
    # Weakening u by 50% should significantly reduce projection norm along u even after EXL3 requant
    assert proj_after < proj_before * 0.75

    # Restore bit-for-bit
    sess.restore(tensor=name)
    restored = sess._read_matrix(sess.entries[name])
    assert torch.allclose(orig, restored, atol=1e-5)


def test_clip_outliers_repairs_corrupted_rows(tmp_path):
    _, sess, _ = _make_session(tmp_path)
    name = "layers.1.mlp.gate.weight"
    # Inject extreme outlier spike into row 0
    sess.apply_edit(name, op="set", scope="row", value=50.0, row=0, row_end=1)
    assert float(sess._read_matrix(sess.entries[name]).abs().max().item()) >= 49.0

    res = sess.clip_outliers(name, sigma=2.0)
    assert res["ok"]
    assert res["clipped"] > 0
    assert float(sess._read_matrix(sess.entries[name]).abs().max().item()) < 49.0


def test_workload_ring_buffer_zero_overhead_opt_in():
    wb = WorkloadBuffer(max_items=16, enabled=False)
    assert not wb.enabled
    assert wb.record_chat(prompt="hello", response="world") is None
    assert wb.summary()["count"] == 0

    wb.set_enabled(True)
    r1 = wb.record_chat(prompt="p1", response="ok ans", finish_reason="stop", tokens=12)
    r2 = wb.record_chat(prompt="p2", response="loop...", finish_reason="stop", argloop=True)
    r3 = wb.record_chat(prompt="p3", response="cut...", finish_reason="length")
    assert r1["outcome"] == "ok"
    assert r2["outcome"] == "looped"
    assert r3["outcome"] == "truncated"
    assert wb.summary()["counts"] == {"ok": 1, "looped": 1, "truncated": 1}

    assert wb.delete_item(r2["id"])
    assert wb.summary()["count"] == 2
    assert wb.clear() == 2
    assert wb.summary()["count"] == 0


def test_recipe_store_builtin_readonly_and_custom_crud(tmp_path):
    store = RecipeStore(recipes_dir=tmp_path / "recipes")
    all_r = store.list_recipes()
    assert len(all_r) == len(BUILTIN_RECIPES)
    assert all(r["builtin"] for r in all_r)
    assert all(r["paper_url"] == PAPER_URL and r["reference_url"] == PROJECT_URL for r in all_r)

    # Built-in cannot be overwritten or deleted directly
    with pytest.raises(ValueError):
        store.save_recipe(all_r[0])
    with pytest.raises(ValueError):
        store.delete_recipe(all_r[0]["id"])

    # Duplicate/fork built-in into editable custom recipe
    fork = store.duplicate_recipe("gdn_dt_bias_loop_fix", "my_custom_dt_fix", name="My Custom Loop Fix")
    assert not fork["builtin"]
    assert fork["id"] == "my_custom_dt_fix"

    # Edit custom recipe
    fork["operation"]["values"] = [0.2, 0.4]
    updated = store.save_recipe(fork)
    assert updated["operation"]["values"] == [0.2, 0.4]
    assert len(store.list_recipes()) == len(BUILTIN_RECIPES) + 1

    # Delete custom recipe
    del_res = store.delete_recipe("my_custom_dt_fix")
    assert del_res["ok"]
    assert len(store.list_recipes()) == len(BUILTIN_RECIPES)


def test_self_rewrite_run_accepts_and_withdraws(tmp_path):
    _, sess, sr = _make_session(tmp_path)

    # Runner that improves whenever dt_bias is modified
    def improving_runner(prompt: str) -> dict:
        if sess._backups:
            return {"text": "Answer is 7, EXL3 find 408 log 0.", "tokens": 10}
        return {"text": "Wait let me double check... wait let me think again...", "tokens": 96}

    run = sr.run_recipe("gdn_dt_bias_loop_fix", improving_runner)
    assert run["verdict"] == "accepted"
    assert run["passed_gate"] is True
    assert run["holdout"]["delta"] > 0.0
    assert run["patch_saved"] is not None
    assert len(sess._backups) > 0

    # Reset and verify auto-withdraw when holdout does NOT improve
    sess.restore(all_tensors=True)
    assert len(sess._backups) == 0

    def flat_runner(prompt: str) -> dict:
        return {"text": "Constant answer.", "tokens": 4}

    run2 = sr.run_recipe("contrastive_direction_ablation", flat_runner)
    assert run2["verdict"] == "withdrawn"
    assert run2["passed_gate"] is False
    assert run2["probe"] is not None
    assert len(run2["probe"]["layers"]) == 4
    # Auto-withdraw restored weights bit-for-bit!
    assert len(sess._backups) == 0


def test_self_rewrite_http_api_routes(tmp_path):
    eng = FakeEngine()
    state = {"engine": eng, "tok": object(), "model": "demo-exl3"}
    # Override dirs to tmp_path after lazy init
    sess = live_weights_api.get_session(state)
    sess.patch_dir = tmp_path / "patches"
    sr = live_weights_api.get_self_rewrite(state)
    sr.recipes.recipes_dir = tmp_path / "recipes"

    st, body = live_weights_api.handle(state, "GET", ["self-rewrite", "status"], "/v1/engine/weights/self-rewrite/status", {})
    assert st == 200
    assert body["paper_url"] == PAPER_URL

    st, body = live_weights_api.handle(state, "GET", ["self-rewrite", "recipes"], "/v1/engine/weights/self-rewrite/recipes", {})
    assert st == 200
    assert len(body["recipes"]) == 4

    st, body = live_weights_api.handle(
        state,
        "POST",
        ["self-rewrite", "recipes", "duplicate"],
        "/v1/engine/weights/self-rewrite/recipes/duplicate",
        {"src_id": "gdn_dt_bias_loop_fix", "new_id": "api_custom_1", "name": "API Custom"},
    )
    assert st == 200
    assert body["recipe"]["id"] == "api_custom_1"

    st, body = live_weights_api.handle(
        state,
        "POST",
        ["self-rewrite", "workload", "config"],
        "/v1/engine/weights/self-rewrite/workload/config",
        {"enabled": True},
    )
    assert st == 200 and body["summary"]["enabled"] is True

    st, body = live_weights_api.handle(
        state,
        "POST",
        ["self-rewrite", "workload", "add"],
        "/v1/engine/weights/self-rewrite/workload/add",
        {"prompt": "Solve 3x+7=28. Stop immediately.", "outcome": "truncated", "reference": "7"},
    )
    assert st == 200 and body["summary"]["count"] == 1

    st, body = live_weights_api.handle(
        state,
        "POST",
        ["self-rewrite", "run"],
        "/v1/engine/weights/self-rewrite/run",
        {"recipe_id": "gdn_dt_bias_loop_fix"},
    )
    assert st == 200
    assert body["verdict"] == "accepted"
    assert body["holdout"]["delta"] > 0

    st, body = live_weights_api.handle(
        state, "GET", ["self-rewrite", "runs"], "/v1/engine/weights/self-rewrite/runs", {}
    )
    assert st == 200 and len(body["runs"]) == 1

    st, body = live_weights_api.handle(
        state, "DELETE", ["self-rewrite", "recipes", "api_custom_1"], "/v1/engine/weights/self-rewrite/recipes/api_custom_1", {}
    )
    assert st == 200 and body["ok"] is True
