"""Tests for EXL3 Live Weights (`engine/live_weights.py` and `server/live_weights_api.py`)."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest
import torch

from tandem_lab_plugin_live_weights.live_weights import (
    LiveWeightsSession,
    discover_weights,
    encode_trellis,
)
from engine.models.flashnext.ref import ExpertBank
from _shim import engine_routes, live_weights_api
from tools.exl3_linear import EXL3Block, decode_trellis


def _make_exl3_block(n: int = 128, k: int = 128, kb: int = 4, seed: int = 7) -> EXL3Block:
    gen = torch.Generator(device="cpu").manual_seed(seed)
    wi = torch.randn((k, n), generator=gen) * 0.45
    trellis = encode_trellis(wi, kb, beam=8, passes=1)
    suh = (torch.sign(torch.randn(k, generator=gen)) * 0.1).to(torch.float16)
    suh = torch.where(suh == 0, torch.full_like(suh, 0.1), suh)
    svh = (torch.sign(torch.randn(n, generator=gen)) * 0.1).to(torch.float16)
    svh = torch.where(svh == 0, torch.full_like(svh, 0.1), svh)
    return EXL3Block(trellis, suh, svh)


def _make_engine():
    W = {
        "embed_tokens.weight": torch.randn(64, 128, dtype=torch.bfloat16) * 0.05,
        "layers.0.input_layernorm.weight": torch.ones(128, dtype=torch.bfloat16),
        "layers.0.self_attn.q_proj": _make_exl3_block(128, 128, kb=4, seed=1),
        "layers.0.self_attn.o_proj": _make_exl3_block(128, 128, kb=35, seed=2),
        "layers.0.mlp.experts.gate_proj": ExpertBank(
            blocks={
                0: _make_exl3_block(128, 128, kb=3, seed=3),
                1: _make_exl3_block(128, 128, kb=3, seed=4),
            }
        ),
        "layers.1.self_attn.q_proj": _make_exl3_block(128, 128, kb=6, seed=5),
        "lm_head": _make_exl3_block(128, 128, kb=8, seed=6),
    }
    return SimpleNamespace(W=W)


@pytest.mark.parametrize("kb", [2, 3, 4, 5, 6, 7, 8, 15, 25, 35])
def test_encode_decode_trellis_roundtrip(kb: int):
    gen = torch.Generator(device="cpu").manual_seed(100 + kb)
    wi = torch.randn((128, 128), generator=gen) * 0.5
    trellis = encode_trellis(wi, kb, beam=8, passes=1)
    assert trellis.dtype == torch.int16
    assert trellis.shape[0] == 8 and trellis.shape[1] == 8
    decoded = decode_trellis(trellis).float()
    assert decoded.shape == (128, 128)
    rmse = float((decoded - wi).square().mean().sqrt().item())
    assert rmse < 0.45
    if kb == 8:
        assert rmse < 0.08


def test_discover_weights_exl3_and_experts():
    eng = _make_engine()
    entries = discover_weights(eng)
    assert "layers.0.self_attn.q_proj" in entries
    assert entries["layers.0.self_attn.q_proj"].kind == "exl3"
    assert entries["layers.0.self_attn.q_proj"].bpw == 4.0
    assert entries["layers.0.self_attn.o_proj"].bpw == 3.5
    assert "layers.0.mlp.experts.gate_proj.experts.0" in entries
    assert entries["layers.0.mlp.experts.gate_proj.experts.0"].expert_id == 0
    assert entries["layers.0.mlp.experts.gate_proj.experts.1"].expert_id == 1
    assert entries["layers.0.input_layernorm.weight"].kind == "tensor"


def test_exact_channel_scale_and_restore(tmp_path: Path):
    eng = _make_engine()
    sess = LiveWeightsSession(eng, model_name="test-exl3", patch_dir=tmp_path)
    name = "layers.0.self_attn.q_proj"
    blk: EXL3Block = eng.W[name]
    orig_w = blk.dequant().float().clone()

    # Exact tensor-wide multiply via svh (zero re-quantization error!)
    res = sess.apply_edit(name, op="multiply", scope="tensor", value=2.0)
    assert res["ok"] is True
    assert res["edit"]["quant_error"]["mode"] == "exact_svh_scale"
    assert res["edit"]["quant_error"]["rmse"] == 0.0
    assert res["modified_tensors"] == 1
    new_w = blk.dequant().float()
    assert torch.allclose(new_w, orig_w * 2.0, rtol=1e-2, atol=1e-3)

    # Exact single output-channel scale via svh
    res_row = sess.apply_edit(name, op="scale_svh", scope="row", row=5, value=0.5)
    assert res_row["edit"]["quant_error"]["mode"] == "exact_svh_scale"
    after_row = blk.dequant().float()
    assert torch.allclose(after_row[5], orig_w[5], rtol=1e-2, atol=1e-3)
    assert torch.allclose(after_row[6], orig_w[6] * 2.0, rtol=1e-2, atol=1e-3)

    # Diff reports the modified tensor
    d = sess.diff()
    assert d["modified_count"] == 1
    assert d["tensors"][0]["name"] == name
    assert d["tensors"][0]["rmse"] > 0

    # Restore restores bit-for-bit original trellis, suh, svh
    r = sess.restore(tensor=name)
    assert r["restored_count"] == 1
    assert r["remaining_modified"] == 0
    assert torch.equal(blk.dequant().float(), orig_w)


def test_exl3_requantize_edit_and_bf16_cache_invalidation(tmp_path: Path):
    eng = _make_engine()
    sess = LiveWeightsSession(eng, model_name="test-exl3", patch_dir=tmp_path)
    name = "layers.1.self_attn.q_proj"  # 6 bpw
    blk: EXL3Block = eng.W[name]
    _ = blk.bf16_cached()
    assert blk._bf16 is not None

    orig_w = blk.dequant().float().clone()
    res = sess.apply_edit(name, op="add", scope="row", row=3, value=0.05)
    assert res["edit"]["quant_error"]["mode"] == "trellis_reencode"
    assert blk._bf16 is None  # cache invalidated!
    edited_w = blk.dequant().float()
    shift = float((edited_w[3] - orig_w[3]).mean().item())
    assert 0.03 < shift < 0.07

    sess.restore(all_tensors=True)
    assert torch.equal(blk.dequant().float(), orig_w)


def test_patch_save_load_delete_and_export(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("TANDEM_LIVE_WEIGHTS_EXPORT_DIR", str(tmp_path / "exports"))
    eng = _make_engine()
    sess = LiveWeightsSession(eng, model_name="test-exl3", patch_dir=tmp_path / "patches")
    name = "layers.0.mlp.experts.gate_proj.experts.1"
    blk: EXL3Block = eng.W["layers.0.mlp.experts.gate_proj"].blocks[1]
    orig_w = blk.dequant().float().clone()

    sess.apply_edit(name, op="multiply", scope="tensor", value=0.25)
    edited_w = blk.dequant().float().clone()

    saved = sess.save_patch("ablate-expert-1", description="75% reduction on E1")
    assert saved["ok"] is True
    assert saved["patch"]["name"] == "ablate-expert-1"
    assert len(sess.list_patches()["patches"]) == 1

    sess.restore(all_tensors=True)
    assert torch.equal(blk.dequant().float(), orig_w)

    loaded = sess.load_patch("ablate-expert-1")
    assert loaded["applied_count"] == 1
    assert torch.allclose(blk.dequant().float(), edited_w, atol=1e-4)

    # Export safetensors: a relative name lands under the configured export dir (never an arbitrary path)
    out_file = tmp_path / "exports" / "edited.safetensors"
    exp = sess.export_safetensors("edited.safetensors", modified_only=True)
    assert out_file.exists()
    assert exp["path"] == str(out_file.resolve())
    assert exp["tensor_count"] == 1
    assert exp["bytes"] > 0

    # Delete patch
    sess.delete_patch("ablate-expert-1")
    assert sess.list_patches()["patches"] == []


def test_inspect_search_layers_outliers_compare_sweep(tmp_path: Path):
    eng = _make_engine()
    sess = LiveWeightsSession(eng, model_name="test-exl3", patch_dir=tmp_path)

    info = sess.inspect_tensor("layers.0.self_attn.q_proj", row=0, col_offset=0, col_limit=16)
    assert info["shape"] == [128, 128]
    assert len(info["row_slice"]["values"]) == 16
    assert info["bpw"] == 4.0
    assert info["scales"] is not None

    srch = sess.search_values("layers.0.self_attn.q_proj", mode="abs_gt", value=0.0, limit=10)
    assert srch["total_hits"] > 0
    assert len(srch["hits"]) == 10

    tracks = sess.layer_tracks()
    assert len(tracks["tracks"]) == 2

    outliers = sess.outlier_scan(threshold_sigma=2.0, limit=10)
    assert "outliers" in outliers

    # Compare & sweep with a mock prompt runner
    sess.apply_edit("layers.0.self_attn.q_proj", op="multiply", scope="tensor", value=1.5)

    def _runner(prompt: str):
        w_norm = float(eng.W["layers.0.self_attn.q_proj"].dequant().float().norm().item())
        return {"text": f"norm={w_norm:.2f} for {prompt}", "tokens": 5, "elapsed_ms": 1.0}

    cmp = sess.compare("hello", _runner)
    assert cmp["changed"] is True
    assert cmp["original"]["text"] != cmp["edited"]["text"]
    assert len(sess._backups) == 1

    sw = sess.sweep("layers.0.self_attn.q_proj", "hello", [0.0, 0.5, 1.0, 2.0], _runner)
    assert len(sw["results"]) == 4
    assert sw["results"][0]["strength"] == 0.0
    assert sw["results"][-1]["strength"] == 2.0


def test_http_api_handler_and_route_matching():
    class FakeEngine:
        pass

    state = {"engine": FakeEngine(), "model": "demo-exl3", "tok": SimpleNamespace()}

    status, st = live_weights_api.handle(state, "GET", ["status"], "/v1/engine/weights/status", {})
    assert status == 200
    assert st["exl3_tensors"] > 0
    assert st["num_experts"] == 4

    status, listed = live_weights_api.handle(
        state, "GET", ["tensors"], "/v1/engine/weights/tensors?format=exl3&layer=0", {}
    )
    assert status == 200
    assert listed["total"] > 0
    tname = listed["tensors"][0]["name"]

    status, edited = live_weights_api.handle(
        state,
        "POST",
        ["edit"],
        "/v1/engine/weights/edit",
        {"name": tname, "op": "multiply", "scope": "tensor", "value": 1.25},
    )
    assert status == 200
    assert edited["modified_tensors"] == 1

    status, cmp = live_weights_api.handle(
        state,
        "POST",
        ["compare"],
        "/v1/engine/weights/compare",
        {"prompt": "Explain EXL3 trellis quantization"},
    )
    assert status == 200
    assert cmp["changed"] is True

    # The plugin has one access rule for every route, reads included: the Lab's `lab_write`
    class _Refused:
        def __init__(self, path):
            self.path, self.allowed, self.result = path, [], None

        def _allowed(self, rule):
            self.allowed.append(rule)
            return False

        def _json(self, status, out, extra_headers=None):
            self.result = (status, out, extra_headers)

    for method, rest in (("GET", ["status"]), ("POST", ["search"]), ("POST", ["edit"]),
                         ("DELETE", ["patches", "p1"])):
        assert live_weights_api._route_known(method, rest) is True
        path = "/v1/lab/live-weights/" + "/".join(rest)
        h = _Refused(path)
        engine_routes.serve(h, state, method, path, {})
        assert h.result[0] == 401 and h.allowed == ["lab_write"]
