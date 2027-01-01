"""The median-based repair clip (`clip_above_median`, route `POST /clip`).

CPU-only and model-free: a synthetic plain tensor and a synthetic 128x128 EXL3 block. The scenario
is the paper's fault-injection experiment: a few rows of an output projection are multiplied by 200
(the damage), then every weight above 15x the median magnitude is clipped (the repair).
"""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest
import torch

from tandem_lab_plugin_live_weights.live_weights import LiveWeightsSession, encode_trellis
from _shim import live_weights_api
from tools.exl3_linear import EXL3Block

NAME = "layers.0.mlp.down_proj"
ROWS = (3, 17, 29, 41, 55, 67, 88, 100)


def _block(seed: int = 7) -> EXL3Block:
    gen = torch.Generator(device="cpu").manual_seed(seed)
    wi = torch.randn((128, 128), generator=gen) * 0.45
    trellis = encode_trellis(wi, 4, beam=8, passes=1)
    suh = (torch.sign(torch.randn(128, generator=gen)) * 0.1).to(torch.float16)
    suh = torch.where(suh == 0, torch.full_like(suh, 0.1), suh)
    svh = (torch.sign(torch.randn(128, generator=gen)) * 0.1).to(torch.float16)
    svh = torch.where(svh == 0, torch.full_like(svh, 0.1), svh)
    return EXL3Block(trellis, suh, svh)


def _session(tmp_path: Path, exl3: bool = False) -> LiveWeightsSession:
    W = {"embed_tokens.weight": torch.randn(16, 128) * 0.05,
         NAME: _block() if exl3 else torch.randn(128, 128) * 0.05}
    return LiveWeightsSession(SimpleNamespace(W=W), model_name="t", patch_dir=tmp_path / "patches")


def test_clip_above_median_repairs_damaged_rows(tmp_path):
    sess = _session(tmp_path)
    orig = sess._read_matrix(sess.entries[NAME]).clone()
    for r in ROWS:
        sess.apply_edit(NAME, op="multiply", scope="row", row=r, value=200.0)
    damaged = sess._read_matrix(sess.entries[NAME]).clone()
    assert float(damaged.abs().max()) > 100 * float(orig.abs().median())

    res = sess.clip_above_median(NAME, factor=15.0)
    assert res["ok"] and res["clipped"] > 0 and res["clipped_fraction"] < 0.1
    fixed = sess._read_matrix(sess.entries[NAME]).clone()
    assert float(fixed.abs().max()) <= res["cap"] * 1.001
    rmse_damaged = float((damaged - orig).square().mean().sqrt())
    rmse_fixed = float((fixed - orig).square().mean().sqrt())
    assert rmse_fixed < rmse_damaged / 10

    sess.restore(all_tensors=True)
    assert torch.allclose(sess._read_matrix(sess.entries[NAME]), orig, atol=1e-6)


def test_clip_above_median_noop_and_validation(tmp_path):
    sess = _session(tmp_path)
    res = sess.clip_above_median(NAME, factor=1000.0)
    assert res["clipped"] == 0 and len(sess._backups) == 0
    for bad in (1.0, 0.0, -3.0, float("nan"), float("inf"), 1001.0):
        with pytest.raises(ValueError):
            sess.clip_above_median(NAME, factor=bad)
    assert len(sess._backups) == 0


def test_clip_above_median_refuses_a_zero_median_tensor(tmp_path):
    """Review finding: with a median magnitude of 0 (more than half of the weights exactly zero)
    the cap became ~0 and the clip wiped every non-zero weight. It must be a clear refusal."""
    W = {"embed_tokens.weight": torch.randn(16, 128) * 0.05,
         NAME: torch.zeros(4, 2)}
    W[NAME][0, 0] = 0.5
    W[NAME][2, 1] = -0.25
    sess = LiveWeightsSession(SimpleNamespace(W=W), model_name="t", patch_dir=tmp_path / "patches")
    with pytest.raises(ValueError, match="median magnitude"):
        sess.clip_above_median(NAME, factor=15.0)
    assert len(sess._backups) == 0
    assert float(sess._read_matrix(sess.entries[NAME]).abs().max()) == 0.5


def test_clip_above_median_on_exl3_and_route(tmp_path):
    sess = _session(tmp_path, exl3=True)
    orig = sess._read_matrix(sess.entries[NAME]).clone()
    for r in (5, 70):
        sess.apply_edit(NAME, op="multiply", scope="row", row=r, value=200.0)
    damaged = sess._read_matrix(sess.entries[NAME]).clone()
    res = sess.clip_above_median(NAME, factor=15.0)
    fixed = sess._read_matrix(sess.entries[NAME]).clone()
    assert res["clipped"] > 0
    # the repaired rows are back in the normal range (re-encode leaves a little quantization slack)
    assert float(fixed.abs().max()) <= res["cap"] * 1.5
    rmse_damaged = float((damaged - orig).square().mean().sqrt())
    rmse_fixed = float((fixed - orig).square().mean().sqrt())
    assert rmse_fixed < rmse_damaged / 10
    assert res["edit"]["op"] == "clip_above_median" and res["edit"]["quant_error"]["mode"].startswith("trellis")
    assert res["edit"]["quant_error"]["encode_attempts"] >= 2      # the stale row scale was corrected

    assert live_weights_api._route_known("POST", ["clip"]) is True
    assert live_weights_api._route_known("GET", ["clip"]) is False
    state = {"engine": SimpleNamespace(W={"embed_tokens.weight": torch.randn(16, 128) * 0.05,
                                           NAME: torch.randn(128, 128) * 0.05}),
             "tok": object(), "model": "t"}
    st, d = live_weights_api.handle(state, "POST", ["clip"], "/v1/engine/weights/clip",
                                    {"name": NAME, "factor": 15})
    assert st == 200 and d["clipped"] == 0
    for bad in ({"name": NAME, "factor": "x"}, {"name": "", "factor": 15}, {"name": NAME, "factor": 0.5}):
        with pytest.raises(Exception) as exc:
            live_weights_api.handle(state, "POST", ["clip"], "/v1/engine/weights/clip", bad)
        assert getattr(exc.value, "status", None) == 400
