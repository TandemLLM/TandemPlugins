"""Regression tests for the EXL3 live-weights follow-up fixes (after 5fec577).

CPU-only and model-free: synthetic 128x128 EXL3 blocks exactly like tests/test_live_weights.py,
no weights are downloaded or loaded and no server is started. `server.app` is imported only in the
runner/lock tests so the real 0.26.0 `_generate_stream` signature is checked.

Covered (bug numbers from reports/engine-report.md):
  1  real-engine compare/sweep call: Sampler, no `temperature=` kwarg, binds to 0.26.0 signature
  2  compare/sweep hold the generation lock across swap+generate+restore (also on failure)
  3  the session gate is state["live_weights_gate"] (server.app.LOCK), not the HTTP access Gate;
     a busy gate is a 409 and changes nothing
  4  get_session lazily creates ONE session under concurrency
  5  1-D tensor row/cell edits are a clean 400 (no uncaught RuntimeError), no backup left
  6  bins / preview_h / preview_w / col_limit reads are clamped
  + invalid op/scope/source leaves no backup; load_patch pre-checks and rolls back; null numeric
    fields are 400; an unknown weights route is 404 before get_session; the auth rule matrix
"""

from __future__ import annotations

import inspect
import json
import sys
import threading
import time
import types
from pathlib import Path
from types import SimpleNamespace

import pytest
import torch
from safetensors.torch import load_file, save_file

from tandem_lab_plugin_live_weights.live_weights import LiveWeightsSession, discover_weights, encode_trellis
from engine.models.flashnext.ref import ExpertBank
from _shim import engine_routes, live_weights_api
from tools.exl3_linear import EXL3Block

Q = "layers.0.self_attn.q_proj"
O = "layers.0.self_attn.o_proj"
NORM = "layers.0.input_layernorm.weight"
EMB = "embed_tokens.weight"


def _make_block(n: int = 128, k: int = 128, kb: int = 4, seed: int = 7) -> EXL3Block:
    gen = torch.Generator(device="cpu").manual_seed(seed)
    wi = torch.randn((k, n), generator=gen) * 0.45
    trellis = encode_trellis(wi, kb, beam=8, passes=1)
    suh = (torch.sign(torch.randn(k, generator=gen)) * 0.1).to(torch.float16)
    suh = torch.where(suh == 0, torch.full_like(suh, 0.1), suh)
    svh = (torch.sign(torch.randn(n, generator=gen)) * 0.1).to(torch.float16)
    svh = torch.where(svh == 0, torch.full_like(svh, 0.1), svh)
    return EXL3Block(trellis, suh, svh)


def _make_engine() -> SimpleNamespace:
    W = {
        EMB: torch.randn(64, 128, dtype=torch.bfloat16) * 0.05,
        NORM: torch.ones(128, dtype=torch.bfloat16),
        Q: _make_block(kb=4, seed=1),
        O: _make_block(kb=35, seed=2),
        "layers.0.mlp.experts.gate_proj": ExpertBank(
            blocks={0: _make_block(kb=3, seed=3), 1: _make_block(kb=3, seed=4)}
        ),
    }
    return SimpleNamespace(W=W)


class FakeGate:
    """EngineLock-shaped gate: acquire(blocking=True, timeout=-1) -> bool, release()."""

    def __init__(self, *, busy: bool = False):
        self.busy = busy
        self.depth = 0
        self.acquires = 0
        self.releases = 0

    def acquire(self, blocking: bool = True, timeout: float = -1) -> bool:
        self.acquires += 1
        if self.busy:
            return False
        self.depth += 1
        return True

    def release(self) -> None:
        self.releases += 1
        self.depth -= 1


class FakeHandler:
    """The two Handler methods engine_routes.serve uses: _allowed and _json."""

    def __init__(self, path: str, *, allow: bool = True):
        self.path = path
        self.allow = allow
        self.allowed: list[str] = []
        self.result = None

    def _allowed(self, rule: str) -> bool:
        self.allowed.append(rule)
        return self.allow

    def _json(self, status, out, extra_headers=None):
        self.result = (status, out, extra_headers)
        return "written"


class FakeTok:
    eos_token_id = 2

    def __call__(self, text, **kw):
        return SimpleNamespace(input_ids=torch.tensor([[1, 2, 3]]))

    def decode(self, ids, skip_special_tokens=True):
        return "tokens:" + ",".join(str(int(i)) for i in ids)


def _state(gate: FakeGate | None = None, engine: SimpleNamespace | None = None) -> dict:
    return {
        "engine": engine if engine is not None else _make_engine(),
        "model": "demo-exl3",
        "tok": FakeTok(),
        "cfg_eos": 2,
        "live_weights_gate": gate if gate is not None else FakeGate(),
    }


# ---------------------------------------------------------------------------------------------
# 1 + 2 + 3: the real-engine runner and the generation lock
# ---------------------------------------------------------------------------------------------
def test_real_runner_passes_sampler_and_binds_to_0_26_0_signature(monkeypatch):
    from engine.sample import Sampler
    from server import app as srv_app

    gate = FakeGate()
    state = _state(gate)
    seen: list[dict] = []

    def fake_generate_stream(*args, **kw):
        eng = state["engine"]
        norm = float(eng.W[Q].dequant().float().norm().item())
        seen.append({"args": args, "kw": kw, "depth": gate.depth, "norm": norm})
        yield 7
        yield int(norm * 100) % 1000

    monkeypatch.setattr(srv_app, "generate_stream", fake_generate_stream)
    sess = live_weights_api.get_session(state)
    orig_norm = float(state["engine"].W[Q].dequant().float().norm().item())
    sess.apply_edit(Q, op="multiply", scope="tensor", value=1.5)
    edited_norm = float(state["engine"].W[Q].dequant().float().norm().item())
    assert edited_norm > orig_norm * 1.3

    runner = live_weights_api._make_prompt_runner(state, temperature=0.5, max_tokens=8)
    res = sess.compare("hello", runner)

    # the generation ran twice, both while the gate was held (edit acquired/released once, compare once)
    assert [s["depth"] for s in seen] == [1, 1]
    assert gate.acquires == 2 and gate.releases == 2 and gate.depth == 0
    # edited run first, original weights during the second run, edited weights restored after
    assert abs(seen[0]["norm"] - edited_norm) < 1e-4
    assert abs(seen[1]["norm"] - orig_norm) < 1e-4
    assert abs(float(state["engine"].W[Q].dequant().float().norm().item()) - edited_norm) < 1e-4
    assert res["changed"] is True and res["has_edits"] is True

    args, kw = seen[0]["args"], seen[0]["kw"]
    assert "temperature" not in kw, "generate_stream has no temperature= keyword in 0.26.0"
    assert isinstance(kw.get("sampler"), Sampler) and kw["sampler"].temperature == 0.5
    assert args[0].shape == (3,) and args[1] == 8 and args[2] == {2}
    assert args[3] is None and args[4] is None and isinstance(args[5], srv_app.Deadline)
    # the exact call binds against the real function's signature (no TypeError)
    inspect.signature(srv_app._generate_stream).bind(*args, **kw)


def test_runner_uses_the_running_app_module_not_a_second_import(monkeypatch):
    """Live bug: under `python -u server/app.py` the app is `__main__`; `from server import app`
    imported a second copy with an empty STATE, so generate_stream raised KeyError('engine') and
    compare/sweep answered 404. The runner must take generate_stream + Deadline from the module
    whose STATE is this request's state."""
    from server import app as srv_app

    class StubDeadline:
        def __init__(self, seconds):
            self.seconds = seconds

    gate = FakeGate()
    state = _state(gate)
    calls: list[dict] = []

    def stub_generate_stream(*args, **kw):
        norm = float(state["engine"].W[Q].dequant().float().norm().item())
        calls.append({"args": args, "kw": kw, "depth": gate.depth, "norm": norm})
        yield 7
        yield int(norm * 100) % 1000

    stub = types.ModuleType("__main__")            # the running app module in production
    stub.STATE = state
    stub.LOCK = gate
    stub.generate_stream = stub_generate_stream
    stub.Deadline = StubDeadline
    monkeypatch.setitem(sys.modules, "__main__", stub)

    # the imported copy must NOT be used: make it fail exactly like the live second import did
    def second_copy_boom(*a, **k):
        raise KeyError("engine")
        yield  # pragma: no cover - makes this a generator

    monkeypatch.setattr(srv_app, "generate_stream", second_copy_boom)

    assert live_weights_api._engine_app_module(state) is stub
    # a state belonging to no loaded module still falls back to the imported app (tests/embedders)
    assert live_weights_api._engine_app_module({"unrelated": True}) is srv_app

    h = FakeHandler("/v1/engine/weights/edit")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/edit",
                        {"name": Q, "op": "multiply", "scope": "tensor", "value": 1.5})
    assert h.result[0] == 200

    h = FakeHandler("/v1/engine/weights/compare")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/compare",
                        {"prompt": "hello", "temperature": 0.4, "max_tokens": 8})
    status, body, _ = h.result
    assert status == 200 and body["changed"] is True, body
    assert len(calls) == 2 and [c["depth"] for c in calls] == [1, 1]
    args, kw = calls[0]["args"], calls[0]["kw"]
    assert isinstance(args[5], StubDeadline)        # Deadline from the SAME running module
    assert args[5].seconds == 60.0
    assert "temperature" not in kw and kw["sampler"].temperature == 0.4

    h = FakeHandler("/v1/engine/weights/sweep")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/sweep",
                        {"name": Q, "prompt": "hello", "strengths": [1.0, 1.3], "max_tokens": 8})
    status, body, _ = h.result
    assert status == 200 and len(body["results"]) == 2
    assert len(calls) == 4 and [c["depth"] for c in calls] == [1, 1, 1, 1]
    assert gate.depth == 0 and gate.acquires == gate.releases


def test_runner_passes_one_row_of_ids_and_uses_the_model_template(monkeypatch):
    """Live bug (real engine): the runner unsqueezed the ids to [1, T]; `generate_stream` takes ONE
    row (the warm-up and the chat path pass `input_ids[0]`) and a 2-D prompt died in the prefill's
    hash with `int() argument must be ... not 'list'` -- an empty reply, no JSON. The prompt must
    also come from the model's own chat template (NemoChonk's is not Qwen's ChatML), thinking off,
    and the end ids must follow the chat path's (an id or a list)."""
    class StubDeadline:
        def __init__(self, seconds):
            self.seconds = seconds

    class TemplateTok:
        eos_token_id = [2, 9]                      # a tokenizer whose end ids are a list

        def __init__(self, allow_system: bool):
            self.allow_system = allow_system
            self.seen: list[tuple] = []

        def apply_chat_template(self, messages, **kw):
            self.seen.append((messages, kw))
            if not self.allow_system and any(m["role"] == "system" for m in messages):
                raise ValueError("this template refuses a system role")
            return SimpleNamespace(input_ids=torch.tensor([[5, 6, 7, 8]]))

        def __call__(self, text, **kw):
            raise AssertionError("the ChatML fallback must not be used when a template answers")

        def decode(self, ids, skip_special_tokens=True):
            return "tokens:" + ",".join(str(int(i)) for i in ids)

    def run_with(tok):
        gate = FakeGate()
        state = _state(gate)
        state["tok"] = tok
        state["cfg_eos"] = None
        state["device"] = "cpu"
        calls: list[dict] = []

        def stub_generate_stream(*args, **kw):
            calls.append({"args": args, "kw": kw})
            yield 11
            yield 12

        stub = types.ModuleType("__main__")
        stub.STATE = state
        stub.LOCK = gate
        stub.generate_stream = stub_generate_stream
        stub.Deadline = StubDeadline
        monkeypatch.setitem(sys.modules, "__main__", stub)
        res = live_weights_api._make_prompt_runner(state, system="be brief", max_tokens=8)("hello")
        return res, calls, gate

    # a template that takes a system role: the first attempt, thinking asked off
    tok = TemplateTok(allow_system=True)
    res, calls, gate = run_with(tok)
    assert res["tokens"] == 2 and res["text"] == "tokens:11,12"
    prompt = calls[0]["args"][0]
    assert isinstance(prompt, torch.Tensor) and prompt.dim() == 1 and prompt.shape == (4,)
    assert prompt.dtype == torch.long and prompt.device.type == "cpu"
    assert calls[0]["args"][1] == 8 and calls[0]["args"][2] == {2, 9}
    assert len(tok.seen) == 1
    assert [m["role"] for m in tok.seen[0][0]] == ["system", "user"]
    assert tok.seen[0][1].get("enable_thinking") is False
    assert gate.depth == 0

    # a template that refuses a system role: the system text goes in front of the user's message
    tok = TemplateTok(allow_system=False)
    res, calls, _ = run_with(tok)
    assert res["tokens"] == 2
    assert tok.seen[-1][0] == [{"role": "user", "content": "be brief\n\nhello"}]
    assert calls[0]["args"][0].shape == (4,)

    # the shape helper itself: a mapping, a plain list, a [1, T] and a [T] tensor all give one row
    assert live_weights_api._one_dim_ids({"input_ids": [[1, 2, 3]]}).shape == (3,)
    assert live_weights_api._one_dim_ids([4, 5]).tolist() == [4, 5]
    assert live_weights_api._one_dim_ids(torch.tensor([[7, 8]])).tolist() == [7, 8]
    assert live_weights_api._one_dim_ids(torch.tensor([9])).dtype == torch.long


def test_an_unexpected_error_answers_json_500_and_frees_the_lock(monkeypatch):
    """Live bug: a TypeError inside the generation escaped to the HTTP handler, which closed the
    socket (curl: empty reply). The weights API must answer JSON, and the generation lock must be
    free again with the weights untouched."""
    class StubDeadline:
        def __init__(self, seconds):
            self.seconds = seconds

    gate = FakeGate()
    state = _state(gate)

    def boom(*args, **kw):
        raise TypeError("int() argument must be a string, a bytes-like object or a real number, "
                        "not 'list'")
        yield  # pragma: no cover - makes this a generator

    stub = types.ModuleType("__main__")
    stub.STATE = state
    stub.LOCK = gate
    stub.generate_stream = boom
    stub.Deadline = StubDeadline
    monkeypatch.setitem(sys.modules, "__main__", stub)

    h = FakeHandler("/v1/engine/weights/compare")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/compare",
                        {"prompt": "hello", "max_tokens": 4})
    status, body, _ = h.result
    assert status == 500 and body["error"]["type"] == "internal_error", body
    assert "TypeError" in body["error"]["message"]
    assert gate.depth == 0 and gate.acquires == gate.releases
    assert live_weights_api.get_session(state).diff()["modified_count"] == 0

    h = FakeHandler("/v1/engine/weights/sweep")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/sweep",
                        {"name": Q, "prompt": "hello", "strengths": [0.9, 1.1], "max_tokens": 4})
    status, body, _ = h.result
    assert status == 500 and body["error"]["type"] == "internal_error", body
    assert gate.depth == 0 and gate.acquires == gate.releases
    # the sweep put the tensor back: nothing is left modified
    assert live_weights_api.get_session(state).diff()["modified_count"] == 0


def test_compare_and_sweep_routes_use_the_lock_and_restore(monkeypatch):
    from server import app as srv_app

    gate = FakeGate()
    state = _state(gate)
    seen: list[dict] = []

    def fake_generate_stream(*args, **kw):
        norm = float(state["engine"].W[Q].dequant().float().norm().item())
        seen.append({"depth": gate.depth, "norm": norm})
        yield 7
        yield int(norm * 100) % 1000

    monkeypatch.setattr(srv_app, "generate_stream", fake_generate_stream)

    # edit through the route (gate #1)
    h = FakeHandler("/v1/engine/weights/edit")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/edit",
                        {"name": Q, "op": "multiply", "scope": "tensor", "value": 1.5})
    assert h.result[0] == 200 and gate.acquires == 1 and gate.releases == 1
    edited = state["engine"].W[Q].dequant().float().clone()

    # compare through the route (gate #2, held across edited run + swap + original run + restore)
    h = FakeHandler("/v1/engine/weights/compare")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/compare",
                        {"prompt": "hello", "temperature": 0.7, "max_tokens": 8})
    status, body, _ = h.result
    assert status == 200 and body["changed"] is True
    assert len(seen) == 2 and [s["depth"] for s in seen] == [1, 1]
    assert gate.acquires == 2 and gate.releases == 2 and gate.depth == 0
    assert torch.allclose(state["engine"].W[Q].dequant().float(), edited)

    # sweep through the route (gate #3, held across all strengths; nested apply_edit does not re-take it)
    before = len(seen)
    h = FakeHandler("/v1/engine/weights/sweep")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/sweep",
                        {"name": Q, "prompt": "hello", "strengths": [1.0, 1.5], "max_tokens": 8})
    status, body, _ = h.result
    assert status == 200 and len(body["results"]) == 2
    assert len(seen) - before == 2
    assert [s["depth"] for s in seen[before:]] == [1, 1]
    assert body["results"][0]["text"] != body["results"][1]["text"]
    assert gate.acquires == 3 and gate.releases == 3 and gate.depth == 0
    # sweep put the edited state back (not the originals), and its temporary backup is gone
    assert torch.allclose(state["engine"].W[Q].dequant().float(), edited)
    assert state["live_weights"].diff()["modified_count"] == 1


def test_compare_holds_lock_and_restores_edited_weights_when_runner_fails(tmp_path: Path):
    gate = FakeGate()
    eng = _make_engine()
    sess = LiveWeightsSession(eng, model_name="demo", patch_dir=tmp_path, gate=gate)
    blk = eng.W[Q]
    original = blk.dequant().float().clone()
    sess.apply_edit(Q, op="multiply", scope="tensor", value=1.5)
    edited = blk.dequant().float().clone()
    calls: list[int] = []

    def runner(prompt: str):
        calls.append(gate.depth)
        if len(calls) == 2:
            assert torch.allclose(blk.dequant().float(), original, atol=1e-4)   # originals swapped in
            raise RuntimeError("runner boom")
        return {"text": "ok", "tokens": 1, "elapsed_ms": 0.0}

    with pytest.raises(RuntimeError, match="runner boom"):
        sess.compare("hello", runner)
    assert calls == [1, 1]                          # lock held for both runs, never released between
    assert gate.acquires == 2 and gate.releases == 2 and gate.depth == 0
    assert torch.allclose(blk.dequant().float(), edited, atol=1e-4)   # edited weights back, not originals
    assert sess.diff()["modified_count"] == 1


def test_sweep_holds_lock_and_restores_pre_sweep_state_on_failure(tmp_path: Path):
    gate = FakeGate()
    eng = _make_engine()
    sess = LiveWeightsSession(eng, model_name="demo", patch_dir=tmp_path, gate=gate)
    blk = eng.W[Q]
    original = blk.dequant().float().clone()
    calls: list[int] = []

    def runner(prompt: str):
        calls.append(gate.depth)
        if len(calls) == 2:
            raise RuntimeError("sweep boom")
        return {"text": "ok", "tokens": 1, "elapsed_ms": 0.0}

    with pytest.raises(RuntimeError, match="sweep boom"):
        sess.sweep(Q, "hello", [1.0, 2.0, 3.0], runner)
    assert calls == [1, 1]
    assert gate.acquires == 1 and gate.releases == 1 and gate.depth == 0
    assert torch.allclose(blk.dequant().float(), original, atol=1e-5)
    assert sess.diff()["modified_count"] == 0 and sess._backups == {}


def test_session_gate_is_generation_lock_not_access_gate(tmp_path: Path):
    class Poison:
        def acquire(self, *a, **k):
            raise AssertionError("state['gate'] (the access Gate) must not be used as the generation lock")

    gate = FakeGate()
    state = _state(gate)
    state["gate"] = Poison()                        # the inert object the first patch passed
    sess = live_weights_api.get_session(state)
    assert sess._gate is gate
    sess.apply_edit(Q, op="multiply", scope="tensor", value=1.5)
    assert gate.acquires == 1 and gate.releases == 1 and gate.depth == 0
    sess.restore(tensor=Q)
    assert gate.acquires == 2 and gate.releases == 2 and gate.depth == 0


def test_busy_gate_is_409_busy_and_changes_nothing(tmp_path: Path):
    busy = FakeGate(busy=True)
    state = _state(busy)
    before = state["engine"].W[Q].dequant().float().clone()
    h = FakeHandler("/v1/engine/weights/edit")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/edit",
                        {"name": Q, "op": "multiply", "scope": "tensor", "value": 2.0})
    status, body, headers = h.result
    assert status == 409 and body["error"]["type"] == "busy"
    assert headers == (("Cache-Control", "no-store"),)
    assert busy.acquires == 1 and busy.releases == 0
    sess = state["live_weights"]
    assert sess.diff()["modified_count"] == 0 and sess._backups == {}
    assert torch.equal(state["engine"].W[Q].dequant().float(), before)


# ---------------------------------------------------------------------------------------------
# 4: one lazily created session under concurrency
# ---------------------------------------------------------------------------------------------
def test_get_session_is_created_once_under_concurrency(monkeypatch):
    from tandem_lab_plugin_live_weights import live_weights as lw_mod

    orig = lw_mod.discover_weights
    calls: list[int] = []
    created: list[int] = []

    def slow_discover(eng):
        calls.append(1)
        time.sleep(0.35)
        return orig(eng)

    class CountingSession(lw_mod.LiveWeightsSession):
        def __init__(self, *a, **k):
            created.append(1)
            super().__init__(*a, **k)

    monkeypatch.setattr(lw_mod, "discover_weights", slow_discover)
    monkeypatch.setattr(lw_mod, "LiveWeightsSession", CountingSession)
    state = _state()
    barrier = threading.Barrier(3)
    out: list = []
    errors: list = []

    def grab():
        try:
            barrier.wait(timeout=5)
            out.append(live_weights_api.get_session(state))
        except Exception as exc:                     # noqa: BLE001
            errors.append(exc)

    threads = [threading.Thread(target=grab) for _ in range(3)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=15)
    assert not errors, errors
    assert len(out) == 3 and out[0] is out[1] is out[2]
    assert state["live_weights"] is out[0]
    assert len(created) == 1, f"constructed {len(created)} sessions, expected 1"
    assert len(calls) <= 2, "one get_session does at most two discover_weights() scans"


# ---------------------------------------------------------------------------------------------
# 5: 1-D tensor edits
# ---------------------------------------------------------------------------------------------
def test_1d_tensor_row_and_cell_edits_are_400_and_leave_no_backup(tmp_path: Path):
    gate = FakeGate()
    state = _state(gate)
    w = state["engine"].W[NORM]
    for scope in ("row", "cell", "block"):
        h = FakeHandler("/v1/engine/weights/edit")
        engine_routes.serve(h, state, "POST", "/v1/engine/weights/edit",
                            {"name": NORM, "op": "multiply", "scope": scope, "row": 5, "col": 3, "value": 2.0})
        status, body, _ = h.result
        assert status == 400 and body["error"]["type"] == "bad_request", (scope, status, body)
        assert "1-D" in body["error"]["message"]
    assert gate.acquires == 0, "an invalid edit must be rejected before taking the lock"
    sess = state["live_weights"]
    assert sess.diff()["modified_count"] == 0 and sess._backups == {}
    assert torch.equal(w, torch.ones(128, dtype=torch.bfloat16))

    # a valid 1-D edit (whole vector) still works
    h = FakeHandler("/v1/engine/weights/edit")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/edit",
                        {"name": NORM, "op": "multiply", "scope": "tensor", "value": 2.0})
    assert h.result[0] == 200
    assert torch.allclose(w.float(), torch.full((128,), 2.0))
    assert sess.diff()["modified_count"] == 1


# ---------------------------------------------------------------------------------------------
# 6: read-parameter clamps
# ---------------------------------------------------------------------------------------------
def test_read_limits_are_clamped(tmp_path: Path):
    state = _state()
    path = ("/v1/engine/weights/tensor?name=" + Q
            + "&bins=200000&preview_h=600&preview_w=9999&col_limit=99999")
    h = FakeHandler(path)
    engine_routes.serve(h, state, "GET", "/v1/engine/weights/tensor", None)
    status, body, _ = h.result
    assert status == 200
    assert len(body["histogram"]["counts"]) == live_weights_api.MAX_BINS
    assert body["heatmap"]["rows"] == live_weights_api.MAX_PREVIEW_H
    assert body["heatmap"]["cols"] == live_weights_api.MAX_PREVIEW_W
    assert body["heatmap"]["rows"] * body["heatmap"]["cols"] < 128 * 128
    assert len(body["row_slice"]["values"]) <= 256

    # defense in depth: the session itself clamps too
    sess = state["live_weights"]
    info = sess.inspect_tensor(Q, bins=100000, preview_h=100000, preview_w=100000)
    assert len(info["histogram"]["counts"]) == 256
    assert info["heatmap"]["rows"] <= 64 and info["heatmap"]["cols"] <= 128


# ---------------------------------------------------------------------------------------------
# related correctness: invalid edits, load_patch, null fields, route order, auth matrix
# ---------------------------------------------------------------------------------------------
def test_invalid_edit_leaves_no_backup_and_no_timeline_record(tmp_path: Path):
    gate = FakeGate()
    state = _state(gate)
    w = state["engine"].W[Q]
    before = w.dequant().float().clone()
    base_events = None
    cases = [
        {"op": "bogus"},
        {"op": "multiply", "scope": "bogus"},
        {"op": "copy_from"},
        {"op": "copy_from", "source_tensor": EMB},          # shape mismatch (64,128) vs (128,128)
        {"op": "multiply", "value": None},
        {"op": "multiply", "value": "abc"},
        {"op": "multiply", "value": float("nan")},
        {"op": "multiply", "row": None},
    ]
    for extra in cases:
        body = {"name": Q, **extra}
        h = FakeHandler("/v1/engine/weights/edit")
        engine_routes.serve(h, state, "POST", "/v1/engine/weights/edit", body)
        status, out, _ = h.result
        assert status == 400 and out["error"]["type"] == "bad_request", (extra, status, out)
        sess = state["live_weights"]
        assert sess.diff()["modified_count"] == 0 and sess._backups == {}
        if base_events is None:
            base_events = sess.timeline()["total"]
        assert sess.timeline()["total"] == base_events
        assert torch.allclose(w.dequant().float(), before)
    assert gate.acquires == 0, "no invalid edit should have reached the generation lock"


def test_load_patch_prechecks_and_rolls_back(tmp_path: Path):
    gate = FakeGate()
    eng = _make_engine()
    patch_dir = tmp_path / "patches"
    sess = LiveWeightsSession(eng, model_name="demo", patch_dir=patch_dir, gate=gate)
    q_blk, o_blk = eng.W[Q], eng.W[O]
    orig_q, orig_o = q_blk.dequant().float().clone(), o_blk.dequant().float().clone()

    sess.apply_edit(Q, op="multiply", scope="tensor", value=1.3)
    sess.apply_edit(O, op="multiply", scope="tensor", value=1.4)
    edited_q, edited_o = q_blk.dequant().float().clone(), o_blk.dequant().float().clone()
    sess.save_patch("good")
    sess.restore(all_tensors=True)
    assert sess.diff()["modified_count"] == 0
    assert torch.allclose(q_blk.dequant().float(), orig_q) and torch.allclose(o_blk.dequant().float(), orig_o)

    good_st = patch_dir / "good.safetensors"
    tensors = load_file(str(good_st))

    def write_patch(name: str, data: dict, names: list[str]) -> None:
        save_file(data, str(patch_dir / f"{name}.safetensors"))
        (patch_dir / f"{name}.json").write_text(json.dumps({"name": name, "tensors": names}), encoding="utf-8")

    # (a) wrong shape on the SECOND tensor: the first must not be applied
    bad = dict(tensors)
    bad[f"{O}.trellis"] = torch.zeros((1, 1, 1), dtype=torch.int16)
    write_patch("badshape", bad, [Q, O])
    # (b) wrong dtype on the first tensor
    bad = dict(tensors)
    bad[f"{Q}.trellis"] = bad[f"{Q}.trellis"].float()
    write_patch("baddtype", bad, [Q, O])
    # (c) missing key on the second tensor
    bad = dict(tensors)
    del bad[f"{O}.suh"]
    write_patch("badmissing", bad, [Q, O])

    base_total = sess.timeline()["total"]
    for name in ("badshape", "baddtype", "badmissing"):
        with pytest.raises(ValueError):
            sess.load_patch(name)
        assert sess.diff()["modified_count"] == 0 and sess._backups == {}
        assert sess.timeline()["total"] == base_total
        assert torch.allclose(q_blk.dequant().float(), orig_q), name
        assert torch.allclose(o_blk.dequant().float(), orig_o), name

    # (d) a failure DURING apply (after tensor q was already written) rolls everything back
    write_patch("good2", tensors, [Q, O])
    real_invalidate = sess._invalidate_caches
    count = {"n": 0}

    def failing_invalidate(entry):
        count["n"] += 1
        if count["n"] == 2:
            raise RuntimeError("apply failed")
        return real_invalidate(entry)

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(sess, "_invalidate_caches", failing_invalidate)
        with pytest.raises(RuntimeError, match="apply failed"):
            sess.load_patch("good2")
    assert sess.diff()["modified_count"] == 0 and sess._backups == {}
    assert sess.timeline()["total"] == base_total
    assert torch.allclose(q_blk.dequant().float(), orig_q)
    assert torch.allclose(o_blk.dequant().float(), orig_o)

    # (e) the untouched good patch still loads on the same session
    res = sess.load_patch("good")
    assert res["applied_count"] == 2 and sorted(res["applied"]) == sorted([Q, O])
    assert sess.diff()["modified_count"] == 2
    assert torch.allclose(q_blk.dequant().float(), edited_q, atol=1e-5)
    assert torch.allclose(o_blk.dequant().float(), edited_o, atol=1e-5)
    assert gate.depth == 0 and gate.acquires == gate.releases


def test_unknown_weights_route_is_404_before_get_session(tmp_path: Path):
    # an unknown route with no engine loaded used to be 503 (get_session ran first); now 404
    state = {"model": "demo-exl3"}
    h = FakeHandler("/v1/engine/weights/nope")
    engine_routes.serve(h, state, "GET", "/v1/engine/weights/nope", None)
    status, body, _ = h.result
    assert status == 404 and body["error"]["type"] == "not_found"
    assert "live_weights" not in state

    # a KNOWN route with no engine is still 503 engine_not_ready
    h = FakeHandler("/v1/engine/weights/status")
    engine_routes.serve(h, state, "GET", "/v1/engine/weights/status", None)
    status, body, _ = h.result
    assert status == 503 and body["error"]["type"] == "engine_not_ready"


def test_null_or_bad_numeric_fields_are_400(tmp_path: Path):
    state = _state()
    w = state["engine"].W[Q]
    before = w.dequant().float().clone()
    for route, body in [
        ("compare", {"prompt": "hi", "temperature": None}),
        ("compare", {"prompt": "hi", "max_tokens": None}),
        ("sweep", {"name": Q, "prompt": "hi", "strengths": [None]}),
        ("sweep", {"name": Q, "prompt": "hi", "strengths": ["abc"]}),
        ("outliers", {"threshold_sigma": None}),
        # task-5: JSON booleans are not numbers
        ("edit", {"name": Q, "op": "multiply", "scope": "tensor", "value": True}),
        ("edit", {"name": Q, "op": "multiply", "scope": "tensor", "row": True}),
        ("compare", {"prompt": "hi", "temperature": True}),
        ("compare", {"prompt": "hi", "max_tokens": True}),
        ("sweep", {"name": Q, "prompt": "hi", "strengths": [True]}),
        ("outliers", {"threshold_sigma": True}),
    ]:
        h = FakeHandler(f"/v1/engine/weights/{route}")
        engine_routes.serve(h, state, "POST", f"/v1/engine/weights/{route}", body)
        status, out, _ = h.result
        assert status == 400 and out["error"]["type"] == "bad_request", (route, body, status, out)
    sess = state["live_weights"]
    assert sess.diff()["modified_count"] == 0 and sess._backups == {}
    assert torch.allclose(w.dequant().float(), before)


@pytest.mark.parametrize("method,rest", [
    ("GET", ["status"]),
    ("GET", ["tensors"]),
    ("GET", ["tensor"]),
    ("POST", ["search"]),
    ("POST", ["outliers"]),
    ("POST", ["edit"]),
    ("POST", ["restore"]),
    ("GET", ["diff"]),
    ("GET", ["timeline"]),
    ("GET", ["layers"]),
    ("POST", ["compare"]),
    ("POST", ["sweep"]),
    ("GET", ["patches"]),
    ("POST", ["patches", "save"]),
    ("POST", ["patches", "load"]),
    ("DELETE", ["patches", "p1"]),
    ("POST", ["export"]),
])
def test_every_route_needs_the_lab_write_rule(method, rest):
    """The plugin asks one rule for everything, reads included: the Lab's `lab_write`."""
    assert live_weights_api._route_known(method, rest) is True
    path = "/v1/lab/live-weights/" + "/".join(rest)
    h = FakeHandler(path, allow=False)
    engine_routes.serve(h, _state(FakeGate()), method, path, {})
    assert h.result[0] == 401 and h.allowed == ["lab_write"]


# ---------------------------------------------------------------------------------------------
# task-5: discovery on the REAL runtime shapes, export dir, read-only GETs, caps, hardening
# ---------------------------------------------------------------------------------------------
def _fused(blocks):
    return EXL3Block.group(blocks, [f"p{i}" for i in range(len(blocks))])


class _MxFP8Like:
    """MXFP8Weight duck type: packed uint8 weight + scale; NOT editable by live weights."""

    def __init__(self):
        self.weight = torch.zeros(32, 32, dtype=torch.uint8)
        self.scale_inv = torch.zeros(1, 1, dtype=torch.uint8)


class _MxFP4BankLike:
    """MXFP4MoEBank duck type: packed uint8 expert tensors; NOT editable."""

    def __init__(self):
        self.w1 = torch.zeros(2, 8, 16, dtype=torch.uint8)
        self.w1_scale = torch.zeros(2, 8, 1, dtype=torch.uint8)
        self.w2 = torch.zeros(2, 8, 8, dtype=torch.uint8)
        self.w2_scale = torch.zeros(2, 8, 1, dtype=torch.uint8)


class _Relu2Like:
    """Relu2Bank duck type: blocks = [(up EXL3Block, down EXL3Block)] per expert."""

    def __init__(self, pairs):
        self.blocks = pairs


class _LoadedLike:
    """LoadedNemoChonk duck type (engine/models/nemochonk/names.py:97)."""

    def __init__(self):
        self.embed = torch.randn(64, 128, dtype=torch.bfloat16) * 0.05
        self.norm = torch.ones(128, dtype=torch.bfloat16)
        self.readout_logit = torch.randn(64, dtype=torch.bfloat16) * 0.01
        self.head = _make_block(kb=6, seed=9)
        self.blocks = [
            {
                "attn_norm": torch.ones(128, dtype=torch.bfloat16),
                "smqa_qkv": _fused([_make_block(kb=4, seed=11), _make_block(kb=4, seed=12),
                                    _make_block(kb=4, seed=13)]),
                "smqa_wo": _make_block(kb=4, seed=14),
                "moe_bank": _Relu2Like([(_make_block(kb=4, seed=15), _make_block(kb=4, seed=16))]),
                "mxfp8_linear": _MxFP8Like(),
                "mxfp4_bank": _MxFP4BankLike(),
            },
            {
                "attn_norm": torch.ones(128, dtype=torch.bfloat16),
                "gdp_qkv_gate": _fused([_make_block(kb=4, seed=17), _make_block(kb=4, seed=18)]),
            },
        ]
        self.mtp = {"mtp_norm": torch.ones(128, dtype=torch.bfloat16),
                    "mtp_linear": _make_block(kb=4, seed=19)}
        self.draft_head = (torch.zeros(4, 4), torch.zeros(4))


_EXPECTED_LOADED_NAMES = {
    "embed_tokens.weight", "norm.weight", "readout_logit", "lm_head",
    "layers.0.attn_norm", "layers.0.smqa_qkv.p0", "layers.0.smqa_qkv.p1", "layers.0.smqa_qkv.p2",
    "layers.0.smqa_wo", "layers.0.moe_bank.experts.0.up", "layers.0.moe_bank.experts.0.down",
    "layers.1.attn_norm", "layers.1.gdp_qkv_gate.p0", "layers.1.gdp_qkv_gate.p1",
    "mtp.mtp_linear", "mtp.mtp_norm",
}


def test_discover_real_runtime_loaded_nemochonk_like(tmp_path: Path):
    """The live bug: JointServing.loaded (LoadedNemoChonk) must be discovered, not only engine.W."""
    loaded = _LoadedLike()
    srv = SimpleNamespace(loaded=loaded, fn=SimpleNamespace(loaded=loaded))
    entries = discover_weights(srv)
    names = set(entries)
    assert names == _EXPECTED_LOADED_NAMES
    assert entries["embed_tokens.weight"].kind == "tensor"
    assert entries["norm.weight"].kind == "tensor"
    assert entries["readout_logit"].kind == "tensor"
    assert entries["lm_head"].kind == "exl3"
    assert entries["layers.0.attn_norm"].kind == "tensor"
    assert entries["layers.0.smqa_wo"].kind == "exl3"
    for p in ("p0", "p1", "p2"):
        e = entries[f"layers.0.smqa_qkv.{p}"]
        assert e.kind == "exl3" and e.group_parent is not None
    assert entries["layers.0.moe_bank.experts.0.up"].kind == "exl3"
    assert entries["layers.0.moe_bank.experts.0.down"].kind == "exl3"
    assert entries["mtp.mtp_linear"].kind == "exl3" and entries["mtp.mtp_norm"].kind == "tensor"
    # packed formats are skipped: not mis-exposed and no crash
    assert not any("mxfp8" in n or "mxfp4" in n for n in names)
    # the same loaded object under engine.loaded and engine.fn.loaded is exposed once
    assert len(entries) == len(_EXPECTED_LOADED_NAMES)
    # the side-slot/runtime copy alone (engine.fn.loaded) works too
    assert set(discover_weights(SimpleNamespace(fn=SimpleNamespace(loaded=loaded)))) == _EXPECTED_LOADED_NAMES

    sess = LiveWeightsSession(srv, model_name="nemochonk-like", patch_dir=tmp_path, gate=FakeGate())
    st = sess.status()
    assert st["ready"] is True and st["total_tensors"] == 16
    assert st["exl3_tensors"] == 10 and st["plain_tensors"] == 6 and st["num_layers"] == 2

    # editing a fused member writes through to the group's storage and restores bit-for-bit
    group = loaded.blocks[0]["smqa_qkv"]
    before = group.member(1).dequant().float().clone()
    other = group.member(0).dequant().float().clone()
    r = sess.apply_edit("layers.0.smqa_qkv.p1", op="multiply", scope="tensor", value=1.25)
    assert r["ok"] is True and sess.diff()["modified_count"] == 1
    assert torch.allclose(group.member(1).dequant().float(), before * 1.25, rtol=1e-2, atol=1e-3)
    assert torch.equal(group.member(0).dequant().float(), other)
    sess.restore(tensor="layers.0.smqa_qkv.p1")
    assert torch.equal(group.member(1).dequant().float(), before)

    # the head (5-bit EXL3) is editable like any other entry
    head_before = loaded.head.dequant().float().clone()
    sess.apply_edit("lm_head", op="multiply", scope="tensor", value=0.9)
    assert not torch.equal(loaded.head.dequant().float(), head_before)
    sess.restore(tensor="lm_head")
    assert torch.equal(loaded.head.dequant().float(), head_before)


def test_discover_loader_weights_like(tmp_path: Path):
    """loader.Weights: .q EXL3Blocks, .g fused groups, .t plain tensors; non-float tensors skipped."""
    q = _make_block(kb=4, seed=21)
    g = _fused([_make_block(kb=4, seed=22), _make_block(kb=4, seed=23)])
    t = torch.randn(8, 8, dtype=torch.bfloat16)
    weights = SimpleNamespace(
        t={"model.norm.weight": t, "packed.u8": torch.zeros(8, 8, dtype=torch.uint8)},
        q={"model.layers.0.self_attn.q_proj": q},
        g={"model.layers.0.self_attn.kv_proj": g},
    )
    srv = SimpleNamespace(weights=weights, fn=SimpleNamespace())
    entries = discover_weights(srv)
    assert set(entries) == {
        "model.norm.weight", "model.layers.0.self_attn.q_proj",
        "model.layers.0.self_attn.kv_proj.p0", "model.layers.0.self_attn.kv_proj.p1",
    }
    assert entries["model.layers.0.self_attn.q_proj"].kind == "exl3"
    assert entries["model.layers.0.self_attn.kv_proj.p1"].kind == "exl3"
    assert "packed.u8" not in entries


def test_export_is_restricted_to_the_export_dir(tmp_path: Path, monkeypatch):
    export_dir = tmp_path / "exports"
    monkeypatch.setenv("TANDEM_LIVE_WEIGHTS_EXPORT_DIR", str(export_dir))
    eng = _make_engine()
    sess = LiveWeightsSession(eng, model_name="demo", patch_dir=tmp_path / "patches")
    sess.apply_edit(Q, op="multiply", scope="tensor", value=1.1)

    # relative filename -> under the export dir, suffix enforced
    exp = sess.export_safetensors("my-edit", modified_only=True)
    out = export_dir / "my-edit.safetensors"
    assert out.exists() and exp["ok"] is True
    assert exp["path"] == str(out.resolve()) and exp["tensor_count"] == 1

    # absolute path inside the export dir is accepted (suffix enforced, dirs created on export)
    inside = export_dir / "sub" / "abs-name"
    exp2 = sess.export_safetensors(str(inside), modified_only=True)
    assert Path(exp2["path"]) == (export_dir / "sub" / "abs-name.safetensors").resolve()
    assert Path(exp2["path"]).exists()

    # outside absolute path is refused and nothing is written
    outside = tmp_path / "outside.safetensors"
    with pytest.raises(ValueError, match="export dir"):
        sess.export_safetensors(str(outside), modified_only=True)
    assert not outside.exists()

    # traversal is refused
    for bad in ("../escape.safetensors", "sub/../../escape.safetensors",
                f"{export_dir}/../escape.safetensors"):
        with pytest.raises(ValueError):
            sess.export_safetensors(bad, modified_only=True)
    assert not (tmp_path / "escape.safetensors").exists()

    # symlink escapes are refused: a symlinked dir and a symlinked file pointing outside
    victim_dir = tmp_path / "victim-dir"
    victim_dir.mkdir()
    (export_dir / "link-dir").symlink_to(victim_dir, target_is_directory=True)
    with pytest.raises(ValueError, match="export dir"):
        sess.export_safetensors("link-dir/payload.safetensors", modified_only=True)
    assert not (victim_dir / "payload.safetensors").exists()
    victim = tmp_path / "victim.sqlite3"
    victim.write_text("keep", encoding="utf-8")
    (export_dir / "link-file.safetensors").symlink_to(victim)
    with pytest.raises(ValueError, match="export dir"):
        sess.export_safetensors("link-file.safetensors", modified_only=True)
    assert victim.read_text(encoding="utf-8") == "keep"

    with pytest.raises(ValueError):
        sess.export_safetensors("   ", modified_only=True)

    # through the API: outside -> 400; relative -> 200 with the absolute path in the answer
    state = _state(engine=eng)
    state["live_weights"] = sess
    h = FakeHandler("/v1/engine/weights/export")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/export", {"path": str(outside)})
    assert h.result[0] == 400 and h.result[1]["error"]["type"] == "bad_request"
    h = FakeHandler("/v1/engine/weights/export")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/export", {"path": "api-export"})
    st, body, _ = h.result
    assert st == 200 and Path(body["path"]) == (export_dir / "api-export.safetensors").resolve()
    assert Path(body["path"]).exists()


def test_export_dir_defaults_under_live_weights_dir(tmp_path: Path, monkeypatch):
    monkeypatch.delenv("TANDEM_LIVE_WEIGHTS_EXPORT_DIR", raising=False)
    monkeypatch.setenv("TANDEM_LIVE_WEIGHTS_DIR", str(tmp_path / "lw"))
    sess = LiveWeightsSession(_make_engine(), model_name="demo", patch_dir=tmp_path / "patches")
    assert sess.export_dir == tmp_path / "lw" / "exports"
    assert not sess.export_dir.exists(), "the export dir is created only on an export"


def test_get_patches_is_read_only_and_hides_patch_dir(tmp_path: Path):
    patch_dir = tmp_path / "not-there" / "patches"
    eng = _make_engine()
    sess = LiveWeightsSession(eng, model_name="demo", patch_dir=patch_dir)
    assert sess.list_patches() == {"patches": []}
    assert not patch_dir.exists() and not patch_dir.parent.exists(), "GET /patches must not mkdir"

    sess.apply_edit(Q, op="multiply", scope="tensor", value=1.1)
    sess.save_patch("p1", description="d")
    out = sess.list_patches()
    assert set(out) == {"patches"} and len(out["patches"]) == 1      # no patch_dir key
    meta = out["patches"][0]
    assert {"name", "model", "description", "created_at", "tensor_count", "tensors", "bytes"} <= set(meta)

    state = _state(engine=eng)
    state["live_weights"] = sess
    h = FakeHandler("/v1/engine/weights/patches")
    engine_routes.serve(h, state, "GET", "/v1/engine/weights/patches", None)
    st, body, _ = h.result
    assert st == 200 and set(body) == {"patches"} and len(body["patches"]) == 1


def test_layers_defaults_to_quick(tmp_path: Path):
    state = _state()
    h = FakeHandler("/v1/engine/weights/layers")
    engine_routes.serve(h, state, "GET", "/v1/engine/weights/layers", None)
    st, quick_body, _ = h.result
    assert st == 200
    track = quick_body["tracks"][0]
    assert track["mean_std"] is None and track["max_abs"] is None and track["max_outlier_ratio"] is None

    h = FakeHandler("/v1/engine/weights/layers?quick=0")
    engine_routes.serve(h, state, "GET", "/v1/engine/weights/layers", None)
    st, full_body, _ = h.result
    assert st == 200 and full_body["tracks"][0]["mean_std"] is not None
    assert full_body["tracks"][0]["max_abs"] is not None and full_body["tracks"][0]["max_outlier_ratio"] is not None

    # the session default matches the API default
    assert state["live_weights"].layer_tracks()["tracks"][0]["mean_std"] is None
    assert state["live_weights"].layer_tracks(quick=False)["tracks"][0]["mean_std"] is not None


def test_backup_budget_refuses_and_releases(tmp_path: Path, monkeypatch):
    eng = _make_engine()
    probe = LiveWeightsSession(eng, model_name="demo", patch_dir=tmp_path, gate=FakeGate())
    per_q = probe._snapshot_nbytes(probe.entries[Q])
    per_o = probe._snapshot_nbytes(probe.entries[O])
    budget = per_q + per_o - 1                    # one backup fits, both do not
    monkeypatch.setenv("TANDEM_LIVE_WEIGHTS_BACKUP_GB", str(budget / 1024 ** 3))
    gate = FakeGate()
    sess = LiveWeightsSession(eng, model_name="demo", patch_dir=tmp_path, gate=gate)
    B = sess.backup_budget_bytes
    assert per_q <= B < per_q + per_o
    o_before = eng.W[O].dequant().float().clone()

    sess.apply_edit(Q, op="multiply", scope="tensor", value=1.1)
    assert sess._backup_bytes == per_q and "layers.0.self_attn.o_proj" not in sess._backups

    # the second backup would exceed the budget: refused, nothing changed, no bytes charged
    with pytest.raises(ValueError, match="BACKUP_GB budget"):
        sess.apply_edit(O, op="multiply", scope="tensor", value=1.1)
    assert sess._backup_bytes == per_q and sess.diff()["modified_count"] == 1
    assert "layers.0.self_attn.o_proj" not in sess._backups
    assert torch.equal(eng.W[O].dequant().float(), o_before)

    # through the API: a 400 with the budget message
    state = _state(engine=eng)
    state["live_weights"] = sess
    h = FakeHandler("/v1/engine/weights/edit")
    engine_routes.serve(h, state, "POST", "/v1/engine/weights/edit",
                        {"name": O, "op": "multiply", "scope": "tensor", "value": 1.1})
    assert h.result[0] == 400 and "BACKUP_GB" in h.result[1]["error"]["message"]

    # restore frees the bytes; the edit that was refused now fits
    sess.restore(tensor=Q)
    assert sess._backup_bytes == 0 and sess._backups == {}
    sess.apply_edit(O, op="multiply", scope="tensor", value=1.1)
    assert sess._backup_bytes == per_o
    sess.restore(all_tensors=True)
    assert sess._backup_bytes == 0

    # an invalid edit never charges the budget
    with pytest.raises(ValueError):
        sess.apply_edit(Q, op="multiply", scope="bogus", value=1.1)
    assert sess._backup_bytes == 0
    assert gate.depth == 0 and gate.acquires == gate.releases


def test_compare_over_budget_refuses_before_generating(tmp_path: Path, monkeypatch):
    eng = _make_engine()
    probe = LiveWeightsSession(eng, model_name="demo", patch_dir=tmp_path, gate=FakeGate())
    per_q = probe._snapshot_nbytes(probe.entries[Q])
    monkeypatch.setenv("TANDEM_LIVE_WEIGHTS_BACKUP_GB", str((per_q + 10) / 1024 ** 3))
    gate = FakeGate()
    sess = LiveWeightsSession(eng, model_name="demo", patch_dir=tmp_path, gate=gate)
    B = sess.backup_budget_bytes
    assert per_q <= B < 2 * per_q
    sess.apply_edit(Q, op="multiply", scope="tensor", value=1.1)   # backup uses per_q; snapshot would add per_q
    calls: list[int] = []

    def runner(prompt: str):
        calls.append(gate.depth)
        return {"text": "ok", "tokens": 1, "elapsed_ms": 0.0}

    with pytest.raises(ValueError, match="compare snapshot"):
        sess.compare("hello", runner)
    assert calls == [], "an over-budget compare must refuse before generating"
    assert sess._backup_bytes == per_q and gate.depth == 0 and gate.acquires == gate.releases


def test_load_patch_oversized_and_backup_budget_rollback(tmp_path: Path, monkeypatch):
    eng = _make_engine()
    patch_dir = tmp_path / "patches"
    probe = LiveWeightsSession(eng, model_name="demo", patch_dir=patch_dir, gate=FakeGate())
    per_q = probe._snapshot_nbytes(probe.entries[Q])
    per_o = probe._snapshot_nbytes(probe.entries[O])

    # a two-tensor patch and a one-tensor patch
    probe.apply_edit(Q, op="multiply", scope="tensor", value=1.1)
    probe.apply_edit(O, op="multiply", scope="tensor", value=1.1)
    probe.save_patch("two")
    probe.restore(all_tensors=True)
    probe.apply_edit(Q, op="multiply", scope="tensor", value=1.1)
    probe.save_patch("one")
    probe.restore(all_tensors=True)
    orig_q, orig_o = eng.W[Q].dequant().float().clone(), eng.W[O].dequant().float().clone()

    # (a) the patch itself is larger than the whole budget: refused before anything is applied
    monkeypatch.setenv("TANDEM_LIVE_WEIGHTS_BACKUP_GB", str((per_q + per_o - 1) / 1024 ** 3))
    sess = LiveWeightsSession(eng, model_name="demo", patch_dir=patch_dir, gate=FakeGate())
    assert per_q + per_o > sess.backup_budget_bytes
    with pytest.raises(ValueError, match="carries .* bytes of tensors, over the TANDEM_LIVE_WEIGHTS_BACKUP_GB budget"):
        sess.load_patch("two")
    assert sess._backups == {} and sess._backup_bytes == 0 and sess.diff()["modified_count"] == 0
    assert sess.timeline()["total"] == 0
    assert torch.equal(eng.W[Q].dequant().float(), orig_q) and torch.equal(eng.W[O].dequant().float(), orig_o)

    # (b) the patch fits, but its pre-load snapshot + new backup would exceed the budget:
    #     the failure during apply rolls everything back and releases every charged byte
    monkeypatch.setenv("TANDEM_LIVE_WEIGHTS_BACKUP_GB", str((per_q + 10) / 1024 ** 3))
    sess2 = LiveWeightsSession(eng, model_name="demo", patch_dir=patch_dir, gate=FakeGate())
    assert sess2.backup_budget_bytes < 2 * per_q
    with pytest.raises(ValueError, match="BACKUP_GB budget"):
        sess2.load_patch("one")
    assert sess2._backups == {} and sess2._backup_bytes == 0 and sess2.diff()["modified_count"] == 0
    assert sess2.timeline()["total"] == 0
    assert torch.equal(eng.W[Q].dequant().float(), orig_q)


def test_duplicate_patch_tensor_names_are_applied_once(tmp_path: Path):
    eng = _make_engine()
    patch_dir = tmp_path / "patches"
    sess = LiveWeightsSession(eng, model_name="demo", patch_dir=patch_dir, gate=FakeGate())
    sess.apply_edit(Q, op="multiply", scope="tensor", value=1.2)
    edited = eng.W[Q].dequant().float().clone()
    sess.save_patch("dup")
    sess.restore(all_tensors=True)

    meta_path = patch_dir / "dup.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    meta["tensors"] = [Q, Q, Q]
    meta_path.write_text(json.dumps(meta), encoding="utf-8")

    res = sess.load_patch("dup")
    assert res["applied_count"] == 1 and res["applied"] == [Q]
    assert sess.diff()["modified_count"] == 1
    assert torch.allclose(eng.W[Q].dequant().float(), edited, atol=1e-5)
    event = sess.timeline()["events"][0]
    assert event["op"] == "load_patch" and event["affected"] == 1


def test_timeline_is_capped(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("TANDEM_LIVE_WEIGHTS_TIMELINE_MAX", "3")
    sess = LiveWeightsSession(_make_engine(), model_name="demo", patch_dir=tmp_path, gate=FakeGate())
    assert sess.timeline_max == 3
    for i in range(5):
        sess.apply_edit(Q, op="multiply", scope="tensor", value=1.0 + 0.01 * (i + 1))
    tl = sess.timeline()
    assert tl["total"] == 3 and len(tl["events"]) == 3
    assert [e["id"] for e in tl["events"]] == [5, 4, 3]       # newest first; ids 1 and 2 trimmed
    sess.restore(tensor=Q)
    tl = sess.timeline()
    assert tl["total"] == 3 and [e["id"] for e in tl["events"]] == [6, 5, 4]
