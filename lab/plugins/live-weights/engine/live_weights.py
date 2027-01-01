"""Live Weight Editor & Inspector for TandemEngine (EXL3 trellis + plain tensors).

Ported from Aero-by-AI/live-weights for TandemEngine's in-process EXL3 runtime:
instead of writing into another process's `/proc/<pid>/mem` as root, this module
operates directly on the loaded PyTorch / EXL3Block / ExpertBank tensors inside
TandemEngine — zero root privileges, works across every EXL3 model family, and
preserves CUDA-graph buffer addresses via in-place tensor writes.

Core capabilities:
  1. EXL3 MUL1 trellis encoder (`encode_trellis`) supporting all integer rates
     K=2..8 and half-integer rates 1.5, 2.5, 3.5 (`kb` in 15, 25, 35).
  2. Universal weight discovery across TandemEngine model families (`EXL3Block`,
     fused `EXL3Block` groups, `ExpertBank` / `PlainMoEBank`, and plain tensors).
  3. In-place live edits:
       - Zero-error exact channel scaling via `svh` / `suh` for row/col/tensor/expert
         scaling and expert ablation.
       - Arbitrary value / cell / row / col / block / tensor / steering / noise edits
         with localized 128-wide Hadamard block rotation + EXL3 trellis re-encoding
         and honest quantization fidelity reporting (`rmse`, `max_abs_err`).
  4. Copy-on-write reversible backups, per-tensor / per-layer / full restore,
     diff inspection, chronological edit timeline, named patches (save/load/delete),
     and `.safetensors` EXL3 checkpoint export.
  5. Inspection & analysis: 2D heatmap previews, row slices, histograms, value
     search, changed-element search, outlier scan, per-layer tracks, and MoE
     expert controls (scale / ablate / copy).
"""

from __future__ import annotations

import json
import math
import os
import re
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import torch

from tools.exl3_linear import (
    EXL3Block,
    HALF_KS,
    KS,
    MUL1,
    _tile_perm_dev,
    decode_trellis,
    hadamard128,
    kb_of,
    rate,
    segments,
    tile_width,
)

# ---------------------------------------------------------------------- MUL1 codebook + EXL3 trellis encoder

_CODEBOOK: dict[str, torch.Tensor] = {}


def mul1_codebook(device: torch.device | str = "cpu") -> torch.Tensor:
    """All 65,536 fp16 values of the EXL3 `MUL1` procedural codebook, as fp32 on `device`."""
    key = str(device)
    cb = _CODEBOOK.get(key)
    if cb is None:
        v = torch.arange(65536, dtype=torch.long, device=device)
        x = (v * MUL1) & 0xFFFFFFFF
        s = (x & 0xFF) + ((x >> 8) & 0xFF) + ((x >> 16) & 0xFF) + ((x >> 24) & 0xFF)
        h = (1024 + s).float()
        k_inv = torch.tensor(0x1EEE, dtype=torch.int16).view(torch.float16).float().to(device)
        k_bias = torch.tensor(0xC931 - 0x10000, dtype=torch.int16).view(torch.float16).float().to(device)
        cb = (h * k_inv + k_bias).to(torch.float16).float()
        _CODEBOOK[key] = cb
    return cb


def _step_bits(kb: int) -> list[int]:
    """Number of new bits shifted into the 16-bit trellis window at each tile position p=0..255."""
    if kb < 10:
        return [kb] * 256
    k0 = kb // 10
    # end(p) = (p + 1) * k0 + (p + 1) // 2 => delta is k0 on even p, k0 + 1 on odd p
    return [k0 if (p % 2 == 0) else (k0 + 1) for p in range(256)]


def _pack_tile_bits(bit_chunks: list[torch.Tensor], steps: list[int], width: int) -> torch.Tensor:
    """Pack per-step bit chunks [T] into int16 trellis words [T, width] matching `decode_trellis`."""
    T = bit_chunks[0].shape[0]
    device = bit_chunks[0].device
    n_words = width // 2
    words = torch.zeros((T, n_words), dtype=torch.int64, device=device)
    bit_pos = 0
    for chunk, s in zip(bit_chunks, steps):
        # MSB-first within each 32-bit word: bit `b` is at word `b // 32`, shift `31 - (b % 32)`.
        for bi in range(s - 1, -1, -1):
            w_idx = bit_pos >> 5
            shift = 31 - (bit_pos & 31)
            words[:, w_idx] |= ((chunk >> bi) & 1) << shift
            bit_pos += 1
    # Pack uint32 into int32, then reinterpret as little-endian int16 pairs [T, width].
    w_i32 = words.to(torch.uint32).view(torch.int32).contiguous()
    return w_i32.view(torch.int16).view(T, width)


@torch.no_grad()
def encode_trellis(
    wi: torch.Tensor,
    kb: int,
    *,
    beam: int | None = None,
    passes: int = 2,
) -> torch.Tensor:
    """Encode rotated fp16/fp32 weight matrix `wi` [KT*16, NT*16] into EXL3 int16 trellis [KT, NT, W].

    Uses vectorized PyTorch beam-search Viterbi decoding over the exact `MUL1` codebook.
    Supports all integer rates K=2..8 and half-integer rates 1.5, 2.5, 3.5 (`kb` in 15, 25, 35).
    """
    assert wi.dim() == 2 and wi.shape[0] % 16 == 0 and wi.shape[1] % 16 == 0, wi.shape
    assert kb in KS + HALF_KS, f"unsupported EXL3 kb={kb}"
    device = wi.device
    KT = wi.shape[0] // 16
    NT = wi.shape[1] // 16
    T = KT * NT
    W = tile_width(kb)
    steps = _step_bits(kb)
    if beam is None:
        max_s = max(steps)
        beam = 16 if max_s >= 7 else (32 if max_s >= 5 else 48)

    # Permute 16x16 tiles into tensor-core trellis order p=0..255: [T, 256]
    perm = _tile_perm_dev(device)
    tiles = wi.float().view(KT, 16, NT, 16).permute(0, 2, 1, 3).reshape(T, 256)
    target = tiles[:, perm].contiguous()  # [T, 256]

    cb = mul1_codebook(device)  # [65536]
    # Precompute choice ranges per step size
    choice_cache: dict[int, torch.Tensor] = {}
    for s in set(steps):
        choice_cache[s] = torch.arange(1 << s, dtype=torch.long, device=device)

    init_win = torch.zeros((T, 1), dtype=torch.long, device=device)
    best_chunks: list[torch.Tensor] = []

    for _pass in range(max(1, passes)):
        B_cur = init_win.shape[1]
        cur_win = init_win  # [T, B_cur]
        cur_err = torch.zeros((T, B_cur), dtype=torch.float32, device=device)
        parents: list[torch.Tensor] = []
        chosen: list[torch.Tensor] = []

        for p in range(256):
            s = steps[p]
            n_ch = 1 << s
            ch = choice_cache[s]  # [n_ch]
            # Expand every active beam state by all 2^s bit choices
            cand_win = ((cur_win.unsqueeze(2) << s) | ch.view(1, 1, n_ch)) & 0xFFFF  # [T, B_cur, n_ch]
            cand_val = cb[cand_win]
            diff = cand_val - target[:, p].view(T, 1, 1)
            cand_err = cur_err.unsqueeze(2) + diff * diff  # [T, B_cur, n_ch]

            flat_err = cand_err.view(T, B_cur * n_ch)
            k_keep = min(beam, B_cur * n_ch)
            top_err, top_idx = torch.topk(flat_err, k=k_keep, dim=1, largest=False, sorted=False)

            par = top_idx // n_ch
            bit_val = top_idx % n_ch
            cur_win = cand_win.view(T, B_cur * n_ch).gather(1, top_idx)
            cur_err = top_err
            B_cur = k_keep
            parents.append(par)
            chosen.append(bit_val)

        # Backtrack the lowest-error path per tile
        idx = cur_err.argmin(dim=1)  # [T]
        end_win = cur_win.gather(1, idx.unsqueeze(1))  # [T, 1]
        chunks: list[torch.Tensor] = [torch.empty(0)] * 256
        for p in range(255, -1, -1):
            chunks[p] = chosen[p].gather(1, idx.unsqueeze(1)).squeeze(1)
            idx = parents[p].gather(1, idx.unsqueeze(1)).squeeze(1)
        best_chunks = chunks
        init_win = end_win

    packed = _pack_tile_bits(best_chunks, steps, W)
    return packed.view(KT, NT, W)


# ---------------------------------------------------------------------- weight taxonomy & discovery

_LAYER_RE = re.compile(r"(?:^|\.)layers\.(\d+)\.")
_EXPERT_RE = re.compile(r"(?:^|\.)experts\.(\d+)(?:\.|$)")


def _parse_layer(name: str) -> int | None:
    m = _LAYER_RE.search(name)
    return int(m.group(1)) if m else None


def _parse_expert(name: str) -> int | None:
    m = _EXPERT_RE.search(name)
    return int(m.group(1)) if m else None


def _parse_component(name: str) -> str:
    low = name.lower()
    if "embed" in low:
        return "embed"
    if "lm_head" in low or low == "head":
        return "head"
    if "norm" in low:
        return "norm"
    if "expert" in low or "moe" in low:
        return "moe"
    if "linear_attn" in low or "gdn" in low or "in_proj_" in low or "conv1d" in low:
        return "gdn"
    if "mamba" in low or "mixer" in low:
        return "mamba"
    if "attn" in low or any(k in low for k in (".q_proj", ".k_proj", ".v_proj", ".o_proj", ".qkv")):
        return "attn"
    if "mlp" in low or any(k in low for k in ("gate_proj", "up_proj", "down_proj", "w1", "w2", "w3")):
        return "mlp"
    return "other"


@dataclass
class WeightEntry:
    """Normalized handle for one editable tensor in the loaded engine."""

    name: str
    kind: str  # "exl3" | "tensor"
    obj: Any  # EXL3Block or torch.Tensor
    shape: tuple[int, ...]
    dtype: str
    kb: int | None = None
    bpw: float | None = None
    nbytes: int = 0
    layer: int | None = None
    component: str = "other"
    expert_id: int | None = None
    group_parent: EXL3Block | None = None
    group_member_idx: int | None = None
    # If this entry is a slice of a 3D plain MoE tensor bank (e.g. bank.w1[e])
    bank_parent: Any = None

    def summary(self, modified: bool = False) -> dict[str, Any]:
        return {
            "name": self.name,
            "kind": self.kind,
            "format": f"EXL3-{self.bpw:g}b" if self.bpw is not None else self.dtype,
            "shape": list(self.shape),
            "dtype": self.dtype,
            "kb": self.kb,
            "bpw": self.bpw,
            "nbytes": self.nbytes,
            "layer": self.layer,
            "component": self.component,
            "expert_id": self.expert_id,
            "modified": modified,
        }


def _extract_weight_dict(engine: Any) -> dict[str, Any]:
    """Locate the editable weight mapping on any TandemEngine serving/runtime object.

    Two shapes exist in 0.26.0:
      * a flat `W` dict (the FakeEngine, tests, some adapters): engine.W, engine.fn.W,
        engine.fn.model.W, engine.fn.desc.W;
      * the served runtime: `engine.loaded` (`JointServing.loaded`, set in
        engine/methods/serving/build.py:123; side slots copy it) -- for NemoChonk a
        `LoadedNemoChonk` (engine/models/nemochonk/names.py:97): embed, norm, readout_logit,
        head, `blocks` (a list of dicts keyed by the block's projections), optional `mtp`;
        for other families a `loader.Weights` (`.t` plain tensors, `.q` EXL3Blocks, `.g` fused
        EXL3 groups) or another object; also `engine.weights` / `engine.fn.weights`, and a
        `weights` object holding EXL3Blocks/tensors in its attributes (older adapters).

    Only EXL3Block (and fused EXL3 groups and EXL3 expert banks), plain floating tensors and
    expert banks of those are exposed. Packed formats the live editor cannot edit (MXFP8Weight,
    MXFP4MoEBank, FP8Block, NVFP4Block, ...) are skipped silently: never mis-exposed, never a
    crash. The first name an object is found under wins and an object already exposed is never
    exposed twice (no duplicate views).
    """
    out: dict[str, Any] = {}
    seen_names: set[str] = set()
    seen_objs: set[int] = set()

    def _is_editable_bank(val: Any) -> bool:
        blocks = getattr(val, "blocks", None)
        if isinstance(blocks, dict) and blocks and all(isinstance(b, EXL3Block) for b in blocks.values()):
            return True
        if (isinstance(blocks, (list, tuple)) and blocks
                and all(isinstance(p, (list, tuple)) and len(p) >= 2
                        and isinstance(p[0], EXL3Block) and isinstance(p[1], EXL3Block) for p in blocks)):
            return True                                       # Relu2Bank: [(up, down)] EXL3 pairs
        dense = getattr(val, "dense", None)
        if isinstance(dense, torch.Tensor) and dense.dim() == 3 and dense.is_floating_point():
            return True
        w1, w2 = getattr(val, "w1", None), getattr(val, "w2", None)
        return (isinstance(w1, torch.Tensor) and isinstance(w2, torch.Tensor)
                and w1.dim() == 3 and w2.dim() == 3 and w1.is_floating_point() and w2.is_floating_point())

    def _add(name: str, val: Any) -> None:
        if not name or name in seen_names:
            return
        if isinstance(val, (list, tuple)):
            for i, item in enumerate(val):
                _add(f"{name}.{i}", item)
            return
        if isinstance(val, EXL3Block):
            if id(val) in seen_objs:
                return
            seen_objs.add(id(val))
        elif isinstance(val, torch.Tensor):
            if id(val) in seen_objs or not val.is_floating_point():
                return
            seen_objs.add(id(val))
        else:
            if id(val) in seen_objs or not _is_editable_bank(val):
                return
            seen_objs.add(id(val))
        seen_names.add(name)
        out[name] = val

    def _walk_dict(prefix: str, d: dict) -> None:
        for key, val in d.items():
            if isinstance(key, str):
                _add(f"{prefix}.{key}" if prefix else key, val)

    def _walk_weights_like(prefix: str, w: Any) -> None:
        """loader.Weights: `.q` EXL3Blocks, `.g` fused EXL3 groups, `.t` plain tensors."""
        for attr in ("q", "g", "t"):
            d = getattr(w, attr, None)
            if isinstance(d, dict):
                _walk_dict(prefix, d)

    def _walk_loaded(prefix: str, loaded: Any) -> None:
        """LoadedNemoChonk-like: named top-level tensors plus `blocks` (list of dicts or dict)."""
        for attr, nm in (("embed", "embed_tokens.weight"), ("norm", "norm.weight"),
                         ("readout_logit", "readout_logit"), ("head", "lm_head")):
            val = getattr(loaded, attr, None)
            if val is not None:
                _add(f"{prefix}.{nm}" if prefix else nm, val)
        blocks = getattr(loaded, "blocks", None)
        if isinstance(blocks, (list, tuple)):
            for i, blk in enumerate(blocks):
                base = f"{prefix}.layers.{i}" if prefix else f"layers.{i}"
                if isinstance(blk, dict):
                    _walk_dict(base, blk)
                else:
                    _add(base, blk)
        elif isinstance(blocks, dict):
            for key, blk in blocks.items():
                base = f"{prefix}.layers.{key}" if prefix else f"layers.{key}"
                if isinstance(blk, dict):
                    _walk_dict(base, blk)
                else:
                    _add(base, blk)
        mtp = getattr(loaded, "mtp", None)
        if isinstance(mtp, dict):
            _walk_dict(f"{prefix}.mtp" if prefix else "mtp", mtp)

    def _walk_container(prefix: str, obj: Any) -> None:
        """One candidate: a W/weights dict, a loader.Weights, a Loaded* object, or an attribute
        bag holding EXL3Blocks/tensors (the older adapter shape)."""
        if obj is None or id(obj) in seen_objs:
            return
        if isinstance(obj, dict):
            _walk_dict(prefix, obj)
        elif hasattr(obj, "blocks") and (hasattr(obj, "embed") or hasattr(obj, "head") or hasattr(obj, "norm")):
            seen_objs.add(id(obj))
            _walk_loaded(prefix, obj)
        elif hasattr(obj, "q") or hasattr(obj, "t"):
            seen_objs.add(id(obj))
            _walk_weights_like(prefix, obj)
        elif hasattr(obj, "__dict__"):
            seen_objs.add(id(obj))
            for attr, val in vars(obj).items():
                if attr.startswith("_"):
                    continue
                base = f"{prefix}.{attr}" if prefix else attr
                if isinstance(val, (EXL3Block, torch.Tensor)):
                    _add(base, val)
                elif isinstance(val, dict):
                    _walk_dict(base, val)
                elif isinstance(val, (list, tuple)):
                    for idx, item in enumerate(val):
                        if isinstance(item, (EXL3Block, torch.Tensor)):
                            _add(f"{base}.{idx}", item)
                        elif isinstance(item, dict):
                            _walk_dict(f"{base}.{idx}", item)
                        elif hasattr(item, "__dict__"):
                            for k, v in vars(item).items():
                                if isinstance(v, (EXL3Block, torch.Tensor)):
                                    _add(f"{base}.{idx}.{k}", v)

    fn = getattr(engine, "fn", None)
    fn_model = getattr(fn, "model", None)
    fn_desc = getattr(fn, "desc", None)
    # 1) the flat W dict path first (FakeEngine, tests, some adapters keep the same names)
    for c in (getattr(engine, "W", None), getattr(fn, "W", None),
              getattr(fn_model, "W", None), getattr(fn_desc, "W", None)):
        if isinstance(c, dict) and c:
            _walk_container("", c)
            break
    # 2) the served runtime: JointServing.loaded (LoadedNemoChonk / loader.Weights / ...), the
    #    side-slot copies (engine.fn.loaded), and weights held directly on engine/fn
    for r in (engine, fn, fn_model, fn_desc):
        if r is None:
            continue
        for attr in ("loaded", "weights"):
            obj = getattr(r, attr, None)
            if obj is not None and id(obj) not in seen_objs:
                _walk_container("", obj)
    return out


def discover_weights(engine: Any) -> dict[str, WeightEntry]:
    """Discover all editable EXL3Block, ExpertBank, and plain tensors in a running TandemEngine."""
    raw = _extract_weight_dict(engine)
    entries: dict[str, WeightEntry] = {}

    def _add_exl3(name: str, blk: EXL3Block, parent: EXL3Block | None = None, midx: int | None = None) -> None:
        entries[name] = WeightEntry(
            name=name,
            kind="exl3",
            obj=blk,
            shape=(blk.N, blk.K),
            dtype="exl3",
            kb=blk.kb,
            bpw=rate(blk.kb),
            nbytes=blk.nbytes,
            layer=_parse_layer(name),
            component=_parse_component(name),
            expert_id=_parse_expert(name),
            group_parent=parent,
            group_member_idx=midx,
        )

    def _add_tensor(name: str, t: torch.Tensor, bank_parent: Any = None) -> None:
        if t.numel() == 0:
            return
        if not t.is_floating_point():
            return
        entries[name] = WeightEntry(
            name=name,
            kind="tensor",
            obj=t,
            shape=tuple(int(s) for s in t.shape),
            dtype=str(t.dtype).replace("torch.", ""),
            nbytes=int(t.numel() * t.element_size()),
            layer=_parse_layer(name),
            component=_parse_component(name),
            expert_id=_parse_expert(name),
            bank_parent=bank_parent,
        )

    for name, val in raw.items():
        if isinstance(val, EXL3Block):
            if val.sizes and val.names and len(val.sizes) == len(val.names) and len(val.sizes) > 1:
                # Expose each member of a fused EXL3Block group as a live view into the group's tensors.
                # A dotted member name is a full tensor name; a bare one ("p0") is scoped by the group's
                # own name so several fused groups in one layer stay distinct
                # (layers.0.smqa_qkv.p0, layers.0.gdp_qkv_gate.p0, ...).
                for idx, mname in enumerate(val.names):
                    full = mname if "." in mname else f"{name}.{mname}"
                    if full in entries:
                        full = f"{name}.{mname}.{idx}"
                    _add_exl3(full, val.member(idx), parent=val, midx=idx)
            else:
                _add_exl3(name, val)
        elif isinstance(val, torch.Tensor):
            _add_tensor(name, val)
        else:
            # Check for ExpertBank (`blocks: dict[int, EXL3Block]` or `dense: Tensor`) or PlainMoEBank
            blocks = getattr(val, "blocks", None)
            dense = getattr(val, "dense", None)
            if isinstance(blocks, dict) and blocks:
                for eid, blk in sorted(blocks.items()):
                    if isinstance(blk, EXL3Block):
                        _add_exl3(f"{name}.experts.{eid}", blk)
            elif (isinstance(blocks, (list, tuple)) and blocks
                  and all(isinstance(p, (list, tuple)) and len(p) >= 2
                          and isinstance(p[0], EXL3Block) and isinstance(p[1], EXL3Block)
                          for p in blocks)):
                # Relu2Bank: [(up EXL3Block, down EXL3Block)] in expert order
                for eid, pair in enumerate(blocks):
                    _add_exl3(f"{name}.experts.{eid}.up", pair[0])
                    _add_exl3(f"{name}.experts.{eid}.down", pair[1])
            elif isinstance(dense, torch.Tensor) and dense.dim() == 3:
                for eid in range(dense.shape[0]):
                    _add_tensor(f"{name}.experts.{eid}", dense[eid], bank_parent=val)
            elif hasattr(val, "w1") and hasattr(val, "w2") and isinstance(val.w1, torch.Tensor) and val.w1.dim() == 3:
                for eid in range(val.w1.shape[0]):
                    _add_tensor(f"{name}.experts.{eid}.w1", val.w1[eid], bank_parent=val)
                    _add_tensor(f"{name}.experts.{eid}.w2", val.w2[eid], bank_parent=val)

    return entries


# ---------------------------------------------------------------------- backup & state

@dataclass
class _TensorBackup:
    kind: str  # "exl3" | "tensor"
    t: torch.Tensor | None = None
    suh: torch.Tensor | None = None
    svh: torch.Tensor | None = None
    data: torch.Tensor | None = None


def _backup_nbytes(bk: _TensorBackup) -> int:
    """Bytes a backup/snapshot copy holds (CPU tensors), for the TANDEM_LIVE_WEIGHTS_BACKUP_GB budget."""
    total = 0
    for t in (bk.t, bk.suh, bk.svh, bk.data):
        if t is not None:
            total += int(t.numel() * t.element_size())
    return total


def _env_float(name: str, default: float) -> float:
    """A numeric environment knob; missing or unparsable -> default."""
    try:
        return float(os.environ.get(name, "") or default)
    except (TypeError, ValueError):
        return default


def _env_gb(name: str, default_gb: float) -> int:
    """An env size in GiB -> bytes; 0 (or negative/invalid) means unlimited (0)."""
    gb = _env_float(name, default_gb)
    if not math.isfinite(gb) or gb <= 0:
        return 0
    return int(gb * 1024 ** 3)


@dataclass
class EditRecord:
    id: int
    ts: float
    tensor: str
    op: str
    scope: str
    params: dict[str, Any]
    affected: int
    quant_error: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "ts": self.ts,
            "tensor": self.tensor,
            "op": self.op,
            "scope": self.scope,
            "params": self.params,
            "affected": self.affected,
            "quant_error": self.quant_error,
        }


# ---------------------------------------------------------------------- main session controller

class LiveWeightsSession:
    """In-process EXL3 + plain tensor live weight editing session for a TandemEngine instance."""

    def __init__(
        self,
        engine: Any,
        *,
        model_name: str = "",
        patch_dir: str | Path | None = None,
        gate: Any = None,
    ):
        self.engine = engine
        self.model_name = model_name or getattr(engine, "model_name", "") or "unknown"
        self._gate = gate
        self._lock = threading.RLock()
        self._gate_depth = 0                      # nested acquisitions of the generation lock
        self.entries: dict[str, WeightEntry] = discover_weights(engine)
        self._backups: dict[str, _TensorBackup] = {}
        self._backup_bytes = 0                    # persistent backups + temporary compare/sweep/load snapshots
        self._timeline: list[EditRecord] = []
        self._next_id = 1
        default_dir = Path(os.environ.get("TANDEM_LIVE_WEIGHTS_DIR") or os.path.join(
            os.environ.get("TANDEM_LAB_DIR") or os.path.expanduser("~/.tandem/lab"), "live-weights"))
        self.patch_dir = Path(patch_dir) if patch_dir is not None else default_dir / "patches"
        # Caps: a backup budget (persistent backups + temporary snapshots; 0 = unlimited) and a timeline
        # length. Read once per session from the environment (TANDEM_LIVE_WEIGHTS_BACKUP_GB, default 8 GiB;
        # TANDEM_LIVE_WEIGHTS_TIMELINE_MAX, default 2000).
        self.backup_budget_bytes = _env_gb("TANDEM_LIVE_WEIGHTS_BACKUP_GB", 8.0)
        self.timeline_max = max(0, int(_env_float("TANDEM_LIVE_WEIGHTS_TIMELINE_MAX", 2000)))
        # Exports may only be written under this directory (never the caller's arbitrary path).
        export_env = os.environ.get("TANDEM_LIVE_WEIGHTS_EXPORT_DIR", "").strip()
        self.export_dir = Path(export_env).expanduser() if export_env else default_dir / "exports"

    # ------------------------------------------------------------------ locking & helpers
    def _acquire_gate(self) -> bool:
        """Take the generation lock for this critical section; nested calls are no-ops.

        The gate is `state["live_weights_gate"]` = `server.app.LOCK` (EngineLock), the same
        lock every generation holds from its prefill to its last token -- NOT the HTTP access
        Gate in `state["gate"]`, which has no acquire/release. Returns True only for the
        outermost acquisition (the one that must be passed to `_release_gate`); a nested call
        returns False. A gate that cannot be taken within 30 s raises TimeoutError (HTTP 409
        busy), and the caller has changed nothing yet.
        """
        if self._gate is None or not hasattr(self._gate, "acquire"):
            return False
        if self._gate_depth > 0:                   # already held by this session's critical section
            self._gate_depth += 1
            return False
        ok = self._gate.acquire(timeout=30)
        if not ok:
            raise TimeoutError("the engine stayed busy for 30 s (a generation holds it)")
        self._gate_depth = 1
        return True

    def _release_gate(self, held: bool) -> None:
        if self._gate_depth > 0:
            self._gate_depth -= 1
        if held and self._gate is not None and hasattr(self._gate, "release"):
            self._gate.release()

    # ---- backup memory budget and timeline cap (task-5)
    def _snapshot_nbytes(self, entry: WeightEntry) -> int:
        """Bytes a `_snapshot(entry)` copy would take (charged BEFORE the copy is made)."""
        if entry.kind == "exl3":
            blk: EXL3Block = entry.obj
            return sum(int(t.numel() * t.element_size()) for t in (blk.t, blk.suh, blk.svh))
        return int(entry.obj.numel() * entry.obj.element_size())

    def _charge(self, nbytes: int, what: str = "backups") -> None:
        """Add `nbytes` to the live-weights memory budget; refuse over it before anything is copied."""
        budget = getattr(self, "backup_budget_bytes", 0)
        if budget > 0 and self._backup_bytes + nbytes > budget:
            raise ValueError(
                f"live-weights {what} would need {self._backup_bytes + nbytes} bytes, over the "
                f"TANDEM_LIVE_WEIGHTS_BACKUP_GB budget of {budget} bytes "
                f"({budget / 1024 ** 3:.2f} GiB); restore or drop edits first")
        self._backup_bytes += nbytes

    def _release(self, nbytes: int) -> None:
        self._backup_bytes = max(0, self._backup_bytes - nbytes)

    def _drop_backup(self, name: str) -> None:
        """Forget a persistent backup and give its bytes back to the budget."""
        bk = self._backups.pop(name, None)
        if bk is not None:
            self._release(_backup_nbytes(bk))

    def _append_timeline(self, rec: EditRecord) -> None:
        """Append an edit record; keep at most TANDEM_LIVE_WEIGHTS_TIMELINE_MAX (trim the oldest)."""
        self._timeline.append(rec)
        limit = getattr(self, "timeline_max", 0)
        if limit > 0 and len(self._timeline) > limit:
            del self._timeline[: len(self._timeline) - limit]

    def _snapshot(self, entry: WeightEntry) -> _TensorBackup:
        """A copy of the entry's current live state (compare/sweep/rollback, on CPU)."""
        if entry.kind == "exl3":
            blk: EXL3Block = entry.obj
            return _TensorBackup(
                kind="exl3",
                t=blk.t.detach().cpu().clone(),
                suh=blk.suh.detach().cpu().clone(),
                svh=blk.svh.detach().cpu().clone(),
            )
        return _TensorBackup(kind="tensor", data=entry.obj.detach().cpu().clone())

    def _restore_snapshot(self, entry: WeightEntry, bk: _TensorBackup) -> None:
        """Put a `_snapshot` back into the live entry and drop cached dequantizations."""
        if bk.kind == "exl3":
            blk: EXL3Block = entry.obj
            blk.t.copy_(bk.t.to(blk.device))
            blk.suh.copy_(bk.suh.to(blk.device))
            blk.svh.copy_(bk.svh.to(blk.device))
            self._invalidate_caches(entry)
        else:
            entry.obj.copy_(bk.data.to(dtype=entry.obj.dtype, device=entry.obj.device))

    def _entry(self, name: str) -> WeightEntry:
        e = self.entries.get(name)
        if e is None:
            raise KeyError(f"unknown tensor: {name!r}")
        return e

    def _ensure_backup(self, entry: WeightEntry) -> None:
        if entry.name in self._backups:
            return
        self._charge(self._snapshot_nbytes(entry), "backup")
        if entry.kind == "exl3":
            blk: EXL3Block = entry.obj
            self._backups[entry.name] = _TensorBackup(
                kind="exl3",
                t=blk.t.detach().cpu().clone(),
                suh=blk.suh.detach().cpu().clone(),
                svh=blk.svh.detach().cpu().clone(),
            )
        else:
            t: torch.Tensor = entry.obj
            self._backups[entry.name] = _TensorBackup(
                kind="tensor",
                data=t.detach().cpu().clone(),
            )

    def _invalidate_caches(self, entry: WeightEntry) -> None:
        if entry.kind == "exl3":
            entry.obj._bf16 = None
            if entry.group_parent is not None:
                entry.group_parent._bf16 = None

    @torch.no_grad()
    def _read_matrix(self, entry: WeightEntry) -> torch.Tensor:
        """Return 2D fp32 matrix [N, K] (or 1D reshaped [1, K] for 1D tensors) on CPU."""
        if entry.kind == "exl3":
            w = entry.obj.dequant().float().cpu()
        else:
            w = entry.obj.detach().float().cpu()
        if w.dim() == 1:
            return w.unsqueeze(0)
        if w.dim() > 2:
            return w.reshape(w.shape[0], -1)
        return w

    @torch.no_grad()
    def _read_original_matrix(self, entry: WeightEntry) -> torch.Tensor:
        bk = self._backups.get(entry.name)
        if bk is None:
            return self._read_matrix(entry)
        if bk.kind == "exl3":
            tmp = EXL3Block(bk.t, bk.suh, bk.svh)
            return tmp.dequant().float().cpu()
        w = bk.data.float().cpu()
        if w.dim() == 1:
            return w.unsqueeze(0)
        if w.dim() > 2:
            return w.reshape(w.shape[0], -1)
        return w

    # ------------------------------------------------------------------ status & listing
    def status(self) -> dict[str, Any]:
        with self._lock:
            exl3_count = sum(1 for e in self.entries.values() if e.kind == "exl3")
            plain_count = len(self.entries) - exl3_count
            total_bytes = sum(e.nbytes for e in self.entries.values())
            layers = sorted({e.layer for e in self.entries.values() if e.layer is not None})
            experts = sorted({e.expert_id for e in self.entries.values() if e.expert_id is not None})
            rates = sorted({e.bpw for e in self.entries.values() if e.bpw is not None})
            return {
                "model": self.model_name,
                "ready": len(self.entries) > 0,
                "total_tensors": len(self.entries),
                "exl3_tensors": exl3_count,
                "plain_tensors": plain_count,
                "modified_tensors": len(self._backups),
                "modified_names": sorted(self._backups.keys()),
                "total_bytes": total_bytes,
                "num_layers": (max(layers) + 1) if layers else 0,
                "num_experts": (max(experts) + 1) if experts else 0,
                "exl3_rates": rates,
                "timeline_count": len(self._timeline),
            }

    def list_tensors(
        self,
        *,
        q: str = "",
        layer: int | None = None,
        component: str | None = None,
        fmt: str | None = None,
        modified_only: bool = False,
        expert_id: int | None = None,
        limit: int = 500,
        offset: int = 0,
    ) -> dict[str, Any]:
        with self._lock:
            ql = q.strip().lower()
            items: list[dict[str, Any]] = []
            for name, e in self.entries.items():
                mod = name in self._backups
                if modified_only and not mod:
                    continue
                if layer is not None and e.layer != layer:
                    continue
                if component and e.component != component:
                    continue
                if fmt == "exl3" and e.kind != "exl3":
                    continue
                if fmt == "plain" and e.kind != "tensor":
                    continue
                if expert_id is not None and e.expert_id != expert_id:
                    continue
                if ql and ql not in name.lower():
                    continue
                items.append(e.summary(modified=mod))
            total = len(items)
            page = items[offset : offset + limit]
            return {"total": total, "offset": offset, "limit": limit, "tensors": page}

    # ------------------------------------------------------------------ inspection: heatmap, row, histogram, scales
    @torch.no_grad()
    def inspect_tensor(
        self,
        name: str,
        *,
        row: int = 0,
        col_offset: int = 0,
        col_limit: int = 64,
        preview_h: int = 48,
        preview_w: int = 64,
        bins: int = 32,
    ) -> dict[str, Any]:
        with self._lock:
            e = self._entry(name)
            mat = self._read_matrix(e)  # [N, K] fp32 CPU
            N, K = mat.shape
            mod = name in self._backups

            flat = mat.reshape(-1)
            w_min = float(flat.min().item())
            w_max = float(flat.max().item())
            w_mean = float(flat.mean().item())
            w_std = float(flat.std(unbiased=False).item())
            w_abs_max = float(flat.abs().max().item())
            w_l2 = float(torch.linalg.vector_norm(flat).item())
            zero_frac = float((flat == 0).float().mean().item())

            # Histogram (clamped here too: a read route must not be able to ask for a huge allocation)
            bins = max(2, min(int(bins), 256))
            lo, hi = w_min, w_max
            if hi <= lo:
                hi = lo + 1e-6
            hist = torch.histc(flat, bins=bins, min=lo, max=hi).long().tolist()
            edges = [lo + (hi - lo) * i / bins for i in range(bins + 1)]

            # Downsampled 2D heatmap preview [ph, pw]
            ph = max(1, min(int(preview_h), N, 64))
            pw = max(1, min(int(preview_w), K, 128))
            # Use adaptive_avg_pool2d for smooth visual overview
            pooled = torch.nn.functional.adaptive_avg_pool2d(
                mat.unsqueeze(0).unsqueeze(0), (ph, pw)
            ).squeeze(0).squeeze(0)
            heatmap = [[round(float(v), 6) for v in r] for r in pooled.tolist()]

            # Row slice
            row_idx = max(0, min(int(row), N - 1))
            c0 = max(0, min(int(col_offset), max(0, K - 1)))
            c1 = min(K, c0 + max(1, min(int(col_limit), 256)))
            row_vals = [round(float(v), 6) for v in mat[row_idx, c0:c1].tolist()]

            row_orig: list[float] | None = None
            diff_summary: dict[str, Any] | None = None
            if mod:
                orig = self._read_original_matrix(e)
                delta = mat - orig
                row_orig = [round(float(v), 6) for v in orig[row_idx, c0:c1].tolist()]
                diff_summary = {
                    "max_abs_diff": float(delta.abs().max().item()),
                    "rmse": float(delta.square().mean().sqrt().item()),
                    "changed_elements": int((delta.abs() > 1e-7).sum().item()),
                    "total_elements": int(delta.numel()),
                }

            scales: dict[str, Any] | None = None
            if e.kind == "exl3":
                blk: EXL3Block = e.obj
                suh = blk.suh[0].detach().float().cpu()
                svh = blk.svh.detach().float().cpu()
                suh_ds = torch.nn.functional.adaptive_avg_pool1d(
                    suh.view(1, 1, -1), min(64, suh.numel())
                ).view(-1).tolist()
                svh_ds = torch.nn.functional.adaptive_avg_pool1d(
                    svh.view(1, 1, -1), min(64, svh.numel())
                ).view(-1).tolist()
                scales = {
                    "kb": blk.kb,
                    "bpw": rate(blk.kb),
                    "suh_min": float(suh.min().item()),
                    "suh_max": float(suh.max().item()),
                    "suh_abs_mean": float(suh.abs().mean().item()),
                    "svh_min": float(svh.min().item()),
                    "svh_max": float(svh.max().item()),
                    "svh_abs_mean": float(svh.abs().mean().item()),
                    "suh_spark": [round(float(v), 5) for v in suh_ds],
                    "svh_spark": [round(float(v), 5) for v in svh_ds],
                }

            return {
                **e.summary(modified=mod),
                "rows": N,
                "cols": K,
                "stats": {
                    "min": w_min,
                    "max": w_max,
                    "mean": w_mean,
                    "std": w_std,
                    "abs_max": w_abs_max,
                    "l2": w_l2,
                    "zero_frac": zero_frac,
                    "outlier_ratio": (w_abs_max / w_std) if w_std > 1e-12 else 0.0,
                },
                "histogram": {"counts": hist, "edges": [round(x, 6) for x in edges]},
                "heatmap": {"rows": ph, "cols": pw, "min": float(pooled.min().item()), "max": float(pooled.max().item()), "data": heatmap},
                "row_slice": {
                    "row": row_idx,
                    "col_offset": c0,
                    "col_end": c1,
                    "values": row_vals,
                    "original": row_orig,
                },
                "diff": diff_summary,
                "scales": scales,
            }

    # ------------------------------------------------------------------ search values / changed
    @torch.no_grad()
    def search_values(
        self,
        name: str,
        *,
        mode: str = "abs_gt",
        value: float = 0.1,
        value_hi: float | None = None,
        limit: int = 100,
    ) -> dict[str, Any]:
        with self._lock:
            e = self._entry(name)
            mat = self._read_matrix(e)
            if mode == "abs_gt":
                mask = mat.abs() > float(value)
            elif mode == "gt":
                mask = mat > float(value)
            elif mode == "lt":
                mask = mat < float(value)
            elif mode == "range":
                hi = float(value_hi) if value_hi is not None else float(value)
                mask = (mat >= float(value)) & (mat <= hi)
            elif mode == "changed":
                orig = self._read_original_matrix(e)
                mask = (mat - orig).abs() > max(1e-7, float(value) if value else 1e-7)
            else:
                raise ValueError(f"unsupported search mode: {mode!r}")

            coords = mask.nonzero(as_tuple=False)
            total = int(coords.shape[0])
            if total > 0:
                vals = mat[coords[:, 0], coords[:, 1]]
                order = vals.abs().argsort(descending=True)[:limit]
                top_coords = coords[order]
                hits = [
                    {"row": int(r), "col": int(c), "value": round(float(mat[r, c].item()), 6)}
                    for r, c in top_coords.tolist()
                ]
            else:
                hits = []
            return {"tensor": name, "mode": mode, "total_hits": total, "hits": hits}

    # ------------------------------------------------------------------ core live editing
    @torch.no_grad()
    def _apply_exl3_matrix_edit(
        self,
        entry: WeightEntry,
        w_target: torch.Tensor,
        touched_rows: tuple[int, int] | None = None,
        touched_cols: tuple[int, int] | None = None,
        beam: int | None = None,
    ) -> dict[str, Any]:
        """Re-encode modified 128-wide Hadamard blocks of an EXL3Block in-place.

        `w_target` is [N, K] fp32 on CPU. Only the affected 128-wide N-blocks (and K-blocks)
        are rotated and re-encoded via `encode_trellis`, then copied in-place into `blk.t` and
        `blk.svh` so CUDA graph pointers remain valid.
        """
        blk: EXL3Block = entry.obj
        N, K = blk.N, blk.K
        dev = blk.device
        H = hadamard128("cpu")

        # Determine affected 128-wide blocks along N (output) and K (input)
        r0, r1 = touched_rows if touched_rows is not None else (0, N)
        c0, c1 = touched_cols if touched_cols is not None else (0, K)
        if r1 <= r0 or c1 <= c0:
            raise ValueError("empty edit selection")
        nb0 = (max(0, r0) // 128) * 128
        nb1 = min(N, ((min(N - 1, max(0, r1 - 1)) // 128) + 1) * 128)
        kb0 = (max(0, c0) // 128) * 128
        kb1 = min(K, ((min(K - 1, max(0, c1 - 1)) // 128) + 1) * 128)

        suh = blk.suh[0].detach().float().cpu()  # [K]
        svh = blk.svh.detach().float().cpu().clone()  # [N]

        # Extract the slice to re-encode in [K_sub, N_sub] orientation (EXL3's W = diag(suh) H Wi H diag(svh))
        w_sub = w_target[nb0:nb1, kb0:kb1].T.contiguous()  # [K_sub, N_sub]
        suh_sub = suh[kb0:kb1]
        safe_suh = torch.where(suh_sub.abs() < 1e-6, torch.ones_like(suh_sub) * 1e-3, suh_sub)
        kt0, kt1 = kb0 // 16, kb1 // 16
        nt0, nt1 = nb0 // 16, nb1 // 16
        full_k = kb0 == 0 and kb1 == K
        tgt = w_target[nb0:nb1, kb0:kb1]
        tgt_peak = tgt.abs().amax(dim=1) if full_k else None
        rescaled_channels = 0
        attempts = 0

        # Encode, then check the stored rows against the requested rows and correct the per-row
        # scale (svh) by the observed ratio. A row's scale is what decides how coarsely it is
        # quantized: after a large edit inflates it (damage, a big multiply) a later edit that
        # shrinks the row back would otherwise be quantized at the old, coarse step. The
        # correction only runs when a row's stored peak is off by more than a third, and only for
        # full-width edits (a column slice shares its rows' scale with the columns left alone).
        for attempt in range(3):
            attempts = attempt + 1
            svh_sub = svh[nb0:nb1]
            safe_svh = torch.where(svh_sub.abs() < 1e-6, torch.ones_like(svh_sub) * 1e-3, svh_sub)
            # Unscale -> inverse Hadamard on both sides -> target Wi
            unscaled = w_sub / (safe_suh.view(-1, 1) * safe_svh.view(1, -1))
            wi_t = (H @ unscaled.view(-1, 128, nb1 - nb0)).view(kb1 - kb0, nb1 - nb0)
            wi_t = (wi_t.view(kb1 - kb0, -1, 128) @ H).view(kb1 - kb0, nb1 - nb0)

            new_tiles = encode_trellis(wi_t, blk.kb, beam=beam)  # [KT_sub, NT_sub, W]
            blk.t[kt0:kt1, nt0:nt1].copy_(new_tiles.to(dev))
            if full_k:
                blk.svh[nb0:nb1].copy_(svh[nb0:nb1].to(dtype=blk.svh.dtype, device=dev))
            self._invalidate_caches(entry)
            if not full_k or attempt == 2:
                break
            stored_peak = self._read_matrix(entry)[nb0:nb1, kb0:kb1].abs().amax(dim=1)
            ratio = stored_peak / tgt_peak.clamp_min(1e-12)
            bad = ((ratio > 1.35) | (ratio < 0.74)) & (tgt_peak > 1e-12)
            if not bool(bad.any()):
                break
            corr = torch.where(bad, (1.0 / ratio).clamp(1.0 / 64.0, 64.0), torch.ones_like(ratio))
            svh[nb0:nb1] = svh[nb0:nb1] * corr
            rescaled_channels += int(bad.sum().item())

        # Measure honest quantization error between requested target and actually stored dequantized weights
        stored_full = self._read_matrix(entry)
        req_slice = w_target[r0:r1, c0:c1]
        got_slice = stored_full[r0:r1, c0:c1]
        err = got_slice - req_slice
        return {
            "mode": "trellis_reencode",
            "kb": blk.kb,
            "bpw": rate(blk.kb),
            "tiles_reencoded": int((kt1 - kt0) * (nt1 - nt0)),
            "rescaled_channels": rescaled_channels,
            "encode_attempts": attempts,
            "rmse": float(err.square().mean().sqrt().item()),
            "max_abs_err": float(err.abs().max().item()),
            "mean_abs_err": float(err.abs().mean().item()),
            "requested_mean": float(req_slice.mean().item()),
            "stored_mean": float(got_slice.mean().item()),
        }

    @torch.no_grad()
    def apply_edit(
        self,
        name: str,
        *,
        op: str,
        scope: str = "tensor",
        value: float = 1.0,
        row: int = 0,
        col: int = 0,
        row_end: int | None = None,
        col_end: int | None = None,
        seed: int | None = None,
        beam: int | None = None,
        source_tensor: str | None = None,
    ) -> dict[str, Any]:
        """Apply a live weight edit in-place to an EXL3Block or plain tensor.

        Supported ops:
          - `multiply`: multiply target elements by `value` (uses exact zero-error `svh`/`suh`
            scaling automatically for EXL3 `tensor`/`row`/`col` scopes!)
          - `zero`: set target elements to 0 (exact zero-error `svh` for EXL3 `tensor`/`row`)
          - `add`: add `value` to target elements
          - `set`: set target elements to `value`
          - `noise`: add Gaussian noise N(0, `value`)
          - `scale_svh`: directly multiply EXL3 output channel scale `svh` by `value`
          - `scale_suh`: directly multiply EXL3 input channel scale `suh` by `value`
          - `copy_from`: copy weights from `source_tensor` (same shape/kind; great for MoE experts!)
        """
        with self._lock:
            e = self._entry(name)
            # Validate op / scope / source BEFORE the gate and before _ensure_backup: an invalid
            # edit must not leave a tensor marked modified (no backup, no timeline record).
            if op not in ("multiply", "zero", "add", "set", "noise", "scale_svh", "scale_suh", "copy_from"):
                raise ValueError(f"unsupported op: {op!r}")
            if scope not in ("cell", "row", "col", "block", "tensor"):
                raise ValueError(f"unsupported scope: {scope!r}")
            if len(e.shape) == 1 and scope in ("row", "cell", "block"):
                raise ValueError(f"1-D tensor {name!r} supports scope 'tensor' or 'col', not {scope!r}")
            src: WeightEntry | None = None
            if op == "copy_from":
                if not source_tensor:
                    raise ValueError("copy_from requires source_tensor")
                src = self._entry(source_tensor)
                if src.shape != e.shape:
                    raise ValueError(f"shape mismatch: {src.shape} != {e.shape}")
            held = self._acquire_gate()
            try:
                self._ensure_backup(e)
                N = e.shape[0]
                K = e.shape[1] if len(e.shape) > 1 else e.shape[0]

                # Resolve coordinate bounds
                if scope == "cell":
                    r0, r1 = max(0, min(row, N - 1)), max(0, min(row, N - 1)) + 1
                    c0, c1 = max(0, min(col, K - 1)), max(0, min(col, K - 1)) + 1
                elif scope == "row":
                    r0 = max(0, min(row, N - 1))
                    r1 = min(N, max(r0 + 1, row_end if row_end is not None else r0 + 1))
                    c0, c1 = 0, K
                elif scope == "col":
                    r0, r1 = 0, N
                    c0 = max(0, min(col, K - 1))
                    c1 = min(K, max(c0 + 1, col_end if col_end is not None else c0 + 1))
                elif scope == "block":
                    r0 = max(0, min(row, N - 1))
                    r1 = min(N, max(r0 + 1, row_end if row_end is not None else min(N, r0 + 16)))
                    c0 = max(0, min(col, K - 1))
                    c1 = min(K, max(c0 + 1, col_end if col_end is not None else min(K, c0 + 16)))
                elif scope == "tensor":
                    r0, r1, c0, c1 = 0, N, 0, K
                else:
                    raise ValueError(f"unsupported scope: {scope!r}")
                if len(e.shape) == 1:
                    r0, r1 = 0, 1                 # the 1-D vector is one row of the [1, K] view
                if r1 <= r0 or c1 <= c0:
                    raise ValueError(f"empty selection for {name!r} (scope={scope!r}, row={row}, col={col})")

                affected = (r1 - r0) * (c1 - c0)
                quant_error: dict[str, Any] = {"mode": "exact", "rmse": 0.0, "max_abs_err": 0.0}

                if op == "copy_from":
                    if src is None:                # validated above; here for the type checker
                        raise ValueError("copy_from requires source_tensor")
                    if e.kind == "exl3" and src.kind == "exl3" and e.kb == src.kb:
                        e.obj.t.copy_(src.obj.t.to(e.obj.device))
                        e.obj.suh.copy_(src.obj.suh.to(e.obj.device))
                        e.obj.svh.copy_(src.obj.svh.to(e.obj.device))
                        self._invalidate_caches(e)
                        quant_error = {"mode": "exact_trellis_copy", "rmse": 0.0, "max_abs_err": 0.0}
                    elif e.kind == "tensor":
                        src_m = self._read_matrix(src).reshape(e.shape)
                        e.obj.copy_(src_m.to(dtype=e.obj.dtype, device=e.obj.device))
                    else:
                        src_m = self._read_matrix(src)
                        quant_error = self._apply_exl3_matrix_edit(e, src_m, beam=beam)
                    affected = N * K

                elif e.kind == "exl3":
                    blk: EXL3Block = e.obj
                    # Fast zero-error path for channel/tensor scaling via svh/suh!
                    if op in ("scale_svh",) or (op in ("multiply", "zero") and scope in ("tensor", "row")):
                        factor = 0.0 if op == "zero" else float(value)
                        blk.svh[r0:r1].mul_(factor)
                        self._invalidate_caches(e)
                        quant_error = {
                            "mode": "exact_svh_scale",
                            "kb": blk.kb,
                            "bpw": rate(blk.kb),
                            "tiles_reencoded": 0,
                            "rmse": 0.0,
                            "max_abs_err": 0.0,
                        }
                    elif op == "scale_suh" or (op in ("multiply", "zero") and scope == "col"):
                        factor = 0.0 if op == "zero" else float(value)
                        blk.suh[0, c0:c1].mul_(factor)
                        self._invalidate_caches(e)
                        quant_error = {
                            "mode": "exact_suh_scale",
                            "kb": blk.kb,
                            "bpw": rate(blk.kb),
                            "tiles_reencoded": 0,
                            "rmse": 0.0,
                            "max_abs_err": 0.0,
                        }
                    else:
                        # General value edit: modify dequantized fp32 target and re-encode affected tiles
                        mat = self._read_matrix(e).clone()
                        sub = mat[r0:r1, c0:c1]
                        if op == "multiply":
                            sub.mul_(float(value))
                        elif op == "zero":
                            sub.zero_()
                        elif op == "add":
                            sub.add_(float(value))
                        elif op == "set":
                            sub.fill_(float(value))
                        elif op == "noise":
                            gen = torch.Generator(device="cpu")
                            if seed is not None:
                                gen.manual_seed(int(seed))
                            sub.add_(torch.randn(sub.shape, generator=gen) * float(value))
                        else:
                            raise ValueError(f"unsupported op: {op!r}")
                        quant_error = self._apply_exl3_matrix_edit(
                            e, mat, touched_rows=(r0, r1), touched_cols=(c0, c1), beam=beam
                        )
                else:
                    # Plain floating-point tensor edit (in-place)
                    t: torch.Tensor = e.obj
                    mat = self._read_matrix(e).clone()
                    sub = mat[r0:r1, c0:c1]
                    if op in ("multiply", "scale_svh", "scale_suh"):
                        sub.mul_(float(value))
                    elif op == "zero":
                        sub.zero_()
                    elif op == "add":
                        sub.add_(float(value))
                    elif op == "set":
                        sub.fill_(float(value))
                    elif op == "noise":
                        gen = torch.Generator(device="cpu")
                        if seed is not None:
                            gen.manual_seed(int(seed))
                        sub.add_(torch.randn(sub.shape, generator=gen) * float(value))
                    else:
                        raise ValueError(f"unsupported op: {op!r}")
                    new_t = mat.reshape(t.shape).to(dtype=t.dtype, device=t.device)
                    t.copy_(new_t)
                    err = t.detach().float().cpu().reshape(mat.shape)[r0:r1, c0:c1] - mat[r0:r1, c0:c1]
                    quant_error = {
                        "mode": f"plain_{e.dtype}",
                        "rmse": float(err.square().mean().sqrt().item()),
                        "max_abs_err": float(err.abs().max().item()),
                    }

                rec = EditRecord(
                    id=self._next_id,
                    ts=time.time(),
                    tensor=name,
                    op=op,
                    scope=scope,
                    params={"value": value, "row": r0, "row_end": r1, "col": c0, "col_end": c1,
                            **({"source_tensor": source_tensor} if source_tensor else {})},
                    affected=affected,
                    quant_error=quant_error,
                )
                self._next_id += 1
                self._append_timeline(rec)
                return {
                    "ok": True,
                    "edit": rec.to_dict(),
                    "modified_tensors": len(self._backups),
                }
            finally:
                self._release_gate(held)

    @torch.no_grad()
    def ablate_direction(
        self,
        name: str,
        direction: list[float] | torch.Tensor,
        alpha: float = 0.1,
        *,
        beam: int | None = None,
    ) -> dict[str, Any]:
        """Rank-1 directional ablation: `W <- W - alpha * u @ (u^T @ W)` (Fan et al., 2026).

        Weakens what output matrix `W` ([N, K]) writes along unit direction `u` ([N]).
        Supports both EXL3 blocks (via Hadamard + trellis re-quantization) and plain tensors.
        `alpha` must be a finite number within ±4 (a negative one amplifies the direction).
        """
        with self._lock:
            e = self._entry(name)
            alpha = float(alpha)
            if not math.isfinite(alpha) or abs(alpha) > 4.0:
                raise ValueError(f"alpha must be a finite number within +-4, got {alpha!r}")
            held = self._acquire_gate()
            try:
                mat = self._read_matrix(e).clone()  # [N, K]
                N, K = mat.shape
                # validate the direction BEFORE the backup: a refused edit must leave nothing behind
                if isinstance(direction, torch.Tensor):
                    u = direction.detach().float().cpu().reshape(-1)
                else:
                    try:
                        u = torch.tensor(direction, dtype=torch.float32).reshape(-1)
                    except (TypeError, ValueError) as exc:
                        raise ValueError("direction must be a list of numbers or a tensor") from exc
                if u.numel() != N:
                    raise ValueError(f"direction length {u.numel()} != tensor output dim {N} for {name}")
                if not bool(torch.isfinite(u).all().item()):
                    raise ValueError("direction must be finite")
                norm = float(u.norm().item())
                if norm < 1e-12:
                    raise ValueError("direction vector has zero norm")
                u = u / norm
                self._ensure_backup(e)
                proj = u @ mat  # [K]
                new_mat = mat - float(alpha) * torch.outer(u, proj)

                if e.kind == "exl3":
                    quant_error = self._apply_exl3_matrix_edit(e, new_mat, beam=beam)
                else:
                    t: torch.Tensor = e.obj
                    new_t = new_mat.reshape(t.shape).to(dtype=t.dtype, device=t.device)
                    t.copy_(new_t)
                    err = t.detach().float().cpu().reshape(mat.shape) - new_mat
                    quant_error = {
                        "mode": f"plain_{e.dtype}",
                        "rmse": float(err.square().mean().sqrt().item()),
                        "max_abs_err": float(err.abs().max().item()),
                    }

                delta = new_mat - mat
                delta_rmse = float(delta.square().mean().sqrt().item())
                rec = EditRecord(
                    id=self._next_id,
                    ts=time.time(),
                    tensor=name,
                    op="ablate_direction",
                    scope="tensor",
                    params={"alpha": float(alpha), "direction_dim": N, "delta_rmse": round(delta_rmse, 6)},
                    affected=N * K,
                    quant_error=quant_error,
                )
                self._next_id += 1
                self._append_timeline(rec)
                return {
                    "ok": True,
                    "edit": rec.to_dict(),
                    "delta_rmse": delta_rmse,
                    "modified_tensors": len(self._backups),
                }
            finally:
                self._release_gate(held)

    @torch.no_grad()
    def clip_outliers(
        self,
        name: str,
        *,
        sigma: float = 5.0,
        max_abs: float | None = None,
        beam: int | None = None,
    ) -> dict[str, Any]:
        """Clip extreme outlier values/rows in `name` to `±cap` (damaged-weight repair).

        `sigma` (0, 1000] times the tensor's std, or an explicit positive `max_abs`. A tensor with
        nothing above the cap is left alone: no backup, no timeline record, nothing marked modified.
        """
        with self._lock:
            e = self._entry(name)
            sigma = float(sigma)
            if not math.isfinite(sigma) or sigma <= 0 or sigma > 1000:
                raise ValueError(f"sigma must be a finite number in (0, 1000], got {sigma!r}")
            if max_abs is not None:
                max_abs = float(max_abs)
                if not math.isfinite(max_abs) or max_abs <= 0:
                    raise ValueError(f"max_abs must be a finite positive number, got {max_abs!r}")
            held = self._acquire_gate()
            try:
                mat = self._read_matrix(e).clone()
                N, K = mat.shape
                std = float(mat.std().item())
                cap = float(max_abs) if max_abs is not None else max(1e-6, float(sigma) * max(std, 1e-6))
                mask = mat.abs() > cap
                clipped_count = int(mask.sum().item())
                if clipped_count == 0:
                    return {
                        "ok": True,
                        "clipped": 0,
                        "cap": cap,
                        "modified_tensors": len(self._backups),
                    }
                self._ensure_backup(e)
                touched_rows_idx = torch.nonzero(mask.any(dim=1), as_tuple=False).reshape(-1)
                r0 = int(touched_rows_idx.min().item())
                r1 = int(touched_rows_idx.max().item()) + 1
                new_mat = mat.clamp(-cap, cap)
                if e.kind == "exl3":
                    quant_error = self._apply_exl3_matrix_edit(
                        e, new_mat, touched_rows=(r0, r1), beam=beam
                    )
                else:
                    t: torch.Tensor = e.obj
                    t.copy_(new_mat.reshape(t.shape).to(dtype=t.dtype, device=t.device))
                    err = t.detach().float().cpu().reshape(mat.shape) - new_mat
                    quant_error = {
                        "mode": f"plain_{e.dtype}",
                        "rmse": float(err.square().mean().sqrt().item()),
                        "max_abs_err": float(err.abs().max().item()),
                    }
                rec = EditRecord(
                    id=self._next_id,
                    ts=time.time(),
                    tensor=name,
                    op="clip_outliers",
                    scope="row",
                    params={"sigma": float(sigma), "cap": round(cap, 6), "row": r0, "row_end": r1},
                    affected=clipped_count,
                    quant_error=quant_error,
                )
                self._next_id += 1
                self._append_timeline(rec)
                return {
                    "ok": True,
                    "clipped": clipped_count,
                    "cap": cap,
                    "rows": [r0, r1],
                    "edit": rec.to_dict(),
                    "modified_tensors": len(self._backups),
                }
            finally:
                self._release_gate(held)

    @torch.no_grad()
    def clip_above_median(
        self,
        name: str,
        *,
        factor: float = 15.0,
        beam: int | None = None,
    ) -> dict[str, Any]:
        """Clip the weights of `name` whose magnitude exceeds `factor` × the median magnitude.

        The repair half of the paper's fault-injection experiment: a few corrupted rows drive an
        output projection to noise, and clipping at 15× the median removes the corruption without
        the original values. A tensor with nothing above the cap is left alone: no backup, no
        timeline record, nothing marked modified.
        """
        with self._lock:
            e = self._entry(name)
            factor = float(factor)
            if not math.isfinite(factor) or factor <= 1.0 or factor > 1000:
                raise ValueError(f"factor must be a finite number in (1, 1000], got {factor!r}")
            held = self._acquire_gate()
            try:
                mat = self._read_matrix(e).clone()
                med = float(mat.abs().median().item())
                if not med > 0.0:
                    # more than half of the weights are exactly zero: the median carries no scale,
                    # and a cap of ~0 would wipe the tensor
                    raise ValueError(
                        "the median magnitude of this tensor is 0 (more than half of its weights "
                        "are exactly zero); a median-based clip is not defined for it")
                cap = factor * med
                mask = mat.abs() > cap
                clipped_count = int(mask.sum().item())
                max_before = float(mat.abs().max().item())
                if clipped_count == 0:
                    return {
                        "ok": True,
                        "clipped": 0,
                        "cap": cap,
                        "median_abs": med,
                        "max_abs": max_before,
                        "modified_tensors": len(self._backups),
                    }
                self._ensure_backup(e)
                touched_rows_idx = torch.nonzero(mask.any(dim=1), as_tuple=False).reshape(-1)
                r0 = int(touched_rows_idx.min().item())
                r1 = int(touched_rows_idx.max().item()) + 1
                new_mat = mat.clamp(-cap, cap)
                if e.kind == "exl3":
                    quant_error = self._apply_exl3_matrix_edit(
                        e, new_mat, touched_rows=(r0, r1), beam=beam
                    )
                else:
                    t: torch.Tensor = e.obj
                    t.copy_(new_mat.reshape(t.shape).to(dtype=t.dtype, device=t.device))
                    err = t.detach().float().cpu().reshape(mat.shape) - new_mat
                    quant_error = {
                        "mode": f"plain_{e.dtype}",
                        "rmse": float(err.square().mean().sqrt().item()),
                        "max_abs_err": float(err.abs().max().item()),
                    }
                rec = EditRecord(
                    id=self._next_id,
                    ts=time.time(),
                    tensor=name,
                    op="clip_above_median",
                    scope="tensor",
                    params={"factor": float(factor), "cap": round(cap, 8), "median_abs": round(med, 8),
                            "row": r0, "row_end": r1},
                    affected=clipped_count,
                    quant_error=quant_error,
                )
                self._next_id += 1
                self._append_timeline(rec)
                return {
                    "ok": True,
                    "clipped": clipped_count,
                    "clipped_fraction": clipped_count / mat.numel(),
                    "cap": cap,
                    "median_abs": med,
                    "max_abs_before": max_before,
                    "max_abs_after": float(new_mat.abs().max().item()),
                    "rows": [r0, r1],
                    "edit": rec.to_dict(),
                    "modified_tensors": len(self._backups),
                }
            finally:
                self._release_gate(held)

    # ------------------------------------------------------------------ restore & diff
    @torch.no_grad()
    def restore(
        self,
        *,
        tensor: str | None = None,
        layer: int | None = None,
        all_tensors: bool = False,
    ) -> dict[str, Any]:
        with self._lock:
            held = self._acquire_gate()
            try:
                if tensor is not None:
                    targets = [tensor] if tensor in self._backups else []
                elif layer is not None:
                    targets = [n for n in list(self._backups.keys()) if self.entries[n].layer == layer]
                elif all_tensors:
                    targets = list(self._backups.keys())
                else:
                    raise ValueError("specify tensor, layer, or all_tensors=True")

                restored: list[str] = []
                for name in targets:
                    bk = self._backups.get(name)
                    if bk is None:
                        continue
                    e = self.entries[name]
                    self._restore_snapshot(e, bk)
                    self._drop_backup(name)         # keep the backup until the copy succeeded; release its bytes
                    restored.append(name)

                if restored:
                    rec = EditRecord(
                        id=self._next_id,
                        ts=time.time(),
                        tensor=tensor or (f"layer.{layer}" if layer is not None else "*"),
                        op="restore",
                        scope="tensor" if tensor else ("layer" if layer is not None else "all"),
                        params={"restored_count": len(restored)},
                        affected=len(restored),
                    )
                    self._next_id += 1
                    self._append_timeline(rec)

                return {
                    "ok": True,
                    "restored": restored,
                    "restored_count": len(restored),
                    "remaining_modified": len(self._backups),
                }
            finally:
                self._release_gate(held)

    @torch.no_grad()
    def diff(self) -> dict[str, Any]:
        with self._lock:
            rows: list[dict[str, Any]] = []
            for name in sorted(self._backups.keys()):
                e = self.entries[name]
                cur = self._read_matrix(e)
                orig = self._read_original_matrix(e)
                delta = cur - orig
                rows.append({
                    **e.summary(modified=True),
                    "max_abs_diff": float(delta.abs().max().item()),
                    "rmse": float(delta.square().mean().sqrt().item()),
                    "l2_diff": float(torch.linalg.vector_norm(delta).item()),
                    "changed_elements": int((delta.abs() > 1e-7).sum().item()),
                    "total_elements": int(delta.numel()),
                })
            return {"modified_count": len(rows), "tensors": rows}

    def timeline(self, limit: int = 200) -> dict[str, Any]:
        with self._lock:
            items = [r.to_dict() for r in self._timeline[-limit:]]
            items.reverse()
            return {"total": len(self._timeline), "events": items}

    # ------------------------------------------------------------------ layer tracks & outlier scan
    @torch.no_grad()
    def layer_tracks(self, *, quick: bool = True) -> dict[str, Any]:
        """Per-layer weight tracks (std, max-abs, outlier ratio, bpw, modified count).

        `quick` is the default: no tensor is dequantized and the three statistics
        (mean_std, max_abs, max_outlier_ratio) are None; pass quick=False for the full scan,
        which reads every layer's matrix (expensive on a large model).
        """
        with self._lock:
            by_layer: dict[int, list[WeightEntry]] = {}
            for e in self.entries.values():
                if e.layer is not None:
                    by_layer.setdefault(e.layer, []).append(e)

            tracks: list[dict[str, Any]] = []
            for li in sorted(by_layer.keys()):
                es = by_layer[li]
                stds: list[float] = []
                maxs: list[float] = []
                outliers: list[float] = []
                bpws: list[float] = []
                mod_cnt = 0
                comps: dict[str, int] = {}
                for e in es:
                    comps[e.component] = comps.get(e.component, 0) + 1
                    if e.name in self._backups:
                        mod_cnt += 1
                    if e.bpw is not None:
                        bpws.append(e.bpw)
                    if not quick:
                        mat = self._read_matrix(e)
                        s = float(mat.std(unbiased=False).item())
                        m = float(mat.abs().max().item())
                        stds.append(s)
                        maxs.append(m)
                        outliers.append((m / s) if s > 1e-12 else 0.0)
                tracks.append({
                    "layer": li,
                    "tensor_count": len(es),
                    "modified_count": mod_cnt,
                    "mean_bpw": round(sum(bpws) / len(bpws), 2) if bpws else None,
                    "mean_std": round(sum(stds) / len(stds), 6) if stds else None,
                    "max_abs": round(max(maxs), 6) if maxs else None,
                    "max_outlier_ratio": round(max(outliers), 2) if outliers else None,
                    "components": comps,
                })
            return {"num_layers": len(tracks), "tracks": tracks}

    @torch.no_grad()
    def outlier_scan(
        self,
        *,
        layer: int | None = None,
        component: str | None = None,
        threshold_sigma: float = 5.0,
        limit: int = 50,
    ) -> dict[str, Any]:
        """Scan tensors for extreme weight outliers (> threshold_sigma * std)."""
        with self._lock:
            results: list[dict[str, Any]] = []
            for name, e in self.entries.items():
                if layer is not None and e.layer != layer:
                    continue
                if component and e.component != component:
                    continue
                mat = self._read_matrix(e)
                std = float(mat.std(unbiased=False).item())
                if std < 1e-12:
                    continue
                abs_m = mat.abs()
                max_val = float(abs_m.max().item())
                ratio = max_val / std
                if ratio < threshold_sigma:
                    continue
                flat_idx = int(abs_m.argmax().item())
                r = flat_idx // mat.shape[1]
                c = flat_idx % mat.shape[1]
                count = int((abs_m > threshold_sigma * std).sum().item())
                results.append({
                    "tensor": name,
                    "layer": e.layer,
                    "component": e.component,
                    "format": f"EXL3-{e.bpw:g}b" if e.bpw is not None else e.dtype,
                    "std": round(std, 6),
                    "max_abs": round(max_val, 6),
                    "outlier_ratio": round(ratio, 2),
                    "outlier_count": count,
                    "peak_row": r,
                    "peak_col": c,
                    "peak_value": round(float(mat[r, c].item()), 6),
                })
            results.sort(key=lambda x: x["outlier_ratio"], reverse=True)
            return {
                "threshold_sigma": threshold_sigma,
                "total_flagged": len(results),
                "outliers": results[:limit],
            }

    # ------------------------------------------------------------------ patches & EXL3 export
    def _safe_patch_name(self, name: str) -> str:
        clean = re.sub(r"[^a-zA-Z0-9._-]", "_", name.strip())
        if not clean or clean in (".", ".."):
            raise ValueError("invalid patch name")
        return clean

    def list_patches(self) -> dict[str, Any]:
        """Saved patches. A GET is a read: it never creates patch_dir and never reveals its
        absolute path -- the answer is `{"patches": [...]}` only (the app stops using patch_dir)."""
        out: list[dict[str, Any]] = []
        if self.patch_dir.is_dir():
            for meta_path in sorted(self.patch_dir.glob("*.json")):
                try:
                    meta = json.loads(meta_path.read_text(encoding="utf-8"))
                    out.append(meta)
                except Exception:
                    continue
        return {"patches": out}

    @torch.no_grad()
    def save_patch(self, name: str, *, description: str = "") -> dict[str, Any]:
        from safetensors.torch import save_file

        with self._lock:
            if not self._backups:
                raise ValueError("no modified tensors to save")
            clean = self._safe_patch_name(name)
            self.patch_dir.mkdir(parents=True, exist_ok=True)
            st_path = self.patch_dir / f"{clean}.safetensors"
            meta_path = self.patch_dir / f"{clean}.json"

            tensors: dict[str, torch.Tensor] = {}
            manifest: list[dict[str, Any]] = []
            for tname in sorted(self._backups.keys()):
                e = self.entries[tname]
                if e.kind == "exl3":
                    blk: EXL3Block = e.obj
                    tensors[f"{tname}.trellis"] = blk.t.detach().cpu().contiguous()
                    tensors[f"{tname}.suh"] = blk.suh.detach().cpu().contiguous()
                    tensors[f"{tname}.svh"] = blk.svh.detach().cpu().contiguous()
                else:
                    tensors[tname] = e.obj.detach().cpu().contiguous()
                manifest.append(e.summary(modified=True))

            save_file(tensors, str(st_path))
            meta = {
                "name": clean,
                "model": self.model_name,
                "description": description,
                "created_at": time.time(),
                "tensor_count": len(manifest),
                "tensors": [m["name"] for m in manifest],
                "bytes": st_path.stat().st_size,
            }
            meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
            return {"ok": True, "patch": meta}

    @torch.no_grad()
    def load_patch(self, name: str) -> dict[str, Any]:
        from safetensors import safe_open

        with self._lock:
            clean = self._safe_patch_name(name)
            st_path = self.patch_dir / f"{clean}.safetensors"
            meta_path = self.patch_dir / f"{clean}.json"
            if not st_path.is_file() or not meta_path.is_file():
                raise FileNotFoundError(f"patch {clean!r} not found")
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            names = meta.get("tensors", [])
            if not isinstance(names, list):
                raise ValueError(f"patch {clean!r}: 'tensors' must be a list")
            # Duplicate tensor names in the meta are de-duplicated: a tensor is applied once.
            seen_names: set[str] = set()
            unique_names: list[str] = []
            for tname in names:
                if not isinstance(tname, str):
                    raise ValueError(f"patch {clean!r}: tensor names must be strings")
                if tname in seen_names:
                    continue
                seen_names.add(tname)
                unique_names.append(tname)

            held = self._acquire_gate()
            try:
                plan: list[tuple[WeightEntry, dict[str, torch.Tensor]]] = []
                with safe_open(str(st_path), framework="pt", device="cpu") as f:
                    keys = set(f.keys())
                    # ---- validate the WHOLE patch before touching a single weight ----
                    for tname in unique_names:
                        if tname not in self.entries:
                            continue
                        e = self.entries[tname]
                        if e.kind == "exl3":
                            blk: EXL3Block = e.obj
                            req = (f"{tname}.trellis", f"{tname}.suh", f"{tname}.svh")
                            missing = [k for k in req if k not in keys]
                            if missing:
                                raise ValueError(f"patch {clean!r}: tensor {tname!r} is missing {missing}")
                            got = {k: f.get_tensor(k) for k in req}
                            for k, want in ((req[0], blk.t), (req[1], blk.suh), (req[2], blk.svh)):
                                t = got[k]
                                if tuple(t.shape) != tuple(want.shape):
                                    raise ValueError(f"patch {clean!r}: {k} shape {tuple(t.shape)} != {tuple(want.shape)}")
                                if k.endswith(".trellis"):
                                    if t.is_floating_point() or t.is_complex() or t.dtype == torch.bool:
                                        raise ValueError(f"patch {clean!r}: {k} must be an integer trellis, got {t.dtype}")
                                elif not t.is_floating_point():
                                    raise ValueError(f"patch {clean!r}: {k} must be a floating scale, got {t.dtype}")
                            plan.append((e, got))
                        else:
                            if tname not in keys:
                                raise ValueError(f"patch {clean!r}: tensor {tname!r} is missing from the file")
                            t = f.get_tensor(tname)
                            if tuple(t.shape) != tuple(e.obj.shape):
                                raise ValueError(f"patch {clean!r}: {tname} shape {tuple(t.shape)} != {tuple(e.obj.shape)}")
                            if t.is_floating_point() != e.obj.is_floating_point():
                                raise ValueError(f"patch {clean!r}: {tname} dtype {t.dtype} cannot load into {e.obj.dtype}")
                            plan.append((e, {tname: t}))

                # Guard: a patch that carries more bytes than the whole backup budget is refused
                # before anything is copied (and before any snapshot is made).
                patch_bytes = sum(int(t.numel() * t.element_size()) for _, got in plan for t in got.values())
                budget = getattr(self, "backup_budget_bytes", 0)
                if budget > 0 and patch_bytes > budget:
                    raise ValueError(
                        f"patch {clean!r} carries {patch_bytes} bytes of tensors, over the "
                        f"TANDEM_LIVE_WEIGHTS_BACKUP_GB budget of {budget} bytes; not applied")

                # ---- apply; any failure puts every target back and forgets backups this load made ----
                # The pre-load snapshots are temporary copies charged to the same budget as the
                # persistent backups until they are released below.
                snap_bytes = sum(self._snapshot_nbytes(e) for e, _ in plan)
                self._charge(snap_bytes, "load_patch snapshot")
                try:
                    snaps = {e.name: self._snapshot(e) for e, _ in plan}
                    new_backups = [e.name for e, _ in plan if e.name not in self._backups]
                    try:
                        for e, got in plan:
                            self._ensure_backup(e)
                            if e.kind == "exl3":
                                blk = e.obj
                                blk.t.copy_(got[f"{e.name}.trellis"].to(blk.device))
                                blk.suh.copy_(got[f"{e.name}.suh"].to(blk.device))
                                blk.svh.copy_(got[f"{e.name}.svh"].to(blk.device))
                                self._invalidate_caches(e)
                            else:
                                e.obj.copy_(got[e.name].to(dtype=e.obj.dtype, device=e.obj.device))
                    except BaseException:
                        for e, _ in plan:
                            try:
                                self._restore_snapshot(e, snaps[e.name])
                            except Exception:               # noqa: BLE001 - keep rolling back the rest
                                pass
                        for n in new_backups:
                            self._drop_backup(n)
                        raise
                finally:
                    self._release(snap_bytes)

                applied = [e.name for e, _ in plan]
                rec = EditRecord(
                    id=self._next_id,
                    ts=time.time(),
                    tensor=f"patch:{clean}",
                    op="load_patch",
                    scope="patch",
                    params={"patch": clean, "applied_count": len(applied)},
                    affected=len(applied),
                )
                self._next_id += 1
                self._append_timeline(rec)
                return {"ok": True, "patch": clean, "applied": applied, "applied_count": len(applied)}
            finally:
                self._release_gate(held)

    def delete_patch(self, name: str) -> dict[str, Any]:
        with self._lock:
            clean = self._safe_patch_name(name)
            st_path = self.patch_dir / f"{clean}.safetensors"
            meta_path = self.patch_dir / f"{clean}.json"
            removed = False
            for p in (st_path, meta_path):
                if p.is_file():
                    p.unlink()
                    removed = True
            if not removed:
                raise FileNotFoundError(f"patch {clean!r} not found")
            return {"ok": True, "deleted": clean}

    def _resolve_export_path(self, out_path: str) -> Path:
        """Resolve an export target that MUST stay under `self.export_dir`.

        A relative name is joined under the export dir; an absolute path is accepted only when it
        already resolves inside it. `..` parts, absolute paths outside and symlinks that resolve
        outside are refused (ValueError -> 400). The `.safetensors` suffix is enforced. The export
        dir is created here, on an actual export only -- never on a read.
        """
        raw = str(out_path or "").strip()
        if not raw:
            raise ValueError("export path is required")
        if any(part == ".." for part in Path(raw).parts):
            raise ValueError("export path must not contain '..'")
        base = self.export_dir.expanduser()
        base.mkdir(parents=True, exist_ok=True)
        base_real = base.resolve()
        p = Path(raw).expanduser()
        cand = p if p.is_absolute() else base_real / p
        resolved = cand.resolve(strict=False)
        try:
            rel = resolved.relative_to(base_real)
        except ValueError:
            raise ValueError(f"export path must stay under the configured export dir ({base_real})") from None
        if not rel.parts:
            raise ValueError("export path must name a file inside the configured export dir")
        if resolved.suffix != ".safetensors":
            resolved = resolved.with_suffix(".safetensors")
        try:
            resolved.relative_to(base_real)
        except ValueError:
            raise ValueError(f"export path must stay under the configured export dir ({base_real})") from None
        return resolved

    @torch.no_grad()
    def export_safetensors(self, out_path: str, *, modified_only: bool = True) -> dict[str, Any]:
        """Export edited EXL3 tensors (or all loaded tensors) to a `.safetensors` file.

        The file is written under the configured export dir only: TANDEM_LIVE_WEIGHTS_EXPORT_DIR,
        else `<TANDEM_LIVE_WEIGHTS_DIR:-~/.tandemllm/live-weights>/exports`. `out_path` may be a
        relative name (joined under that dir) or an absolute path inside it; anything else raises
        ValueError (HTTP 400). The answer's `path` is the absolute written file.
        """
        from safetensors.torch import save_file

        with self._lock:
            dest = self._resolve_export_path(out_path)
            target_names = sorted(self._backups.keys()) if modified_only else sorted(self.entries.keys())
            if not target_names:
                raise ValueError("no tensors to export")
            dest.parent.mkdir(parents=True, exist_ok=True)     # sub-dirs under the export dir, on export only

            tensors: dict[str, torch.Tensor] = {}
            for tname in target_names:
                e = self.entries[tname]
                if e.kind == "exl3":
                    blk: EXL3Block = e.obj
                    tensors[f"{tname}.trellis"] = blk.t.detach().cpu().contiguous()
                    tensors[f"{tname}.suh"] = blk.suh.detach().cpu().contiguous()
                    tensors[f"{tname}.svh"] = blk.svh.detach().cpu().contiguous()
                    tensors[f"{tname}.mul1"] = torch.tensor(MUL1, dtype=torch.int64)
                else:
                    tensors[tname] = e.obj.detach().cpu().contiguous()

            save_file(
                tensors,
                str(dest),
                metadata={
                    "format": "tandemllm-exl3-live-weights",
                    "model": self.model_name,
                    "modified_only": str(bool(modified_only)).lower(),
                    "tensor_count": str(len(target_names)),
                },
            )
            return {
                "ok": True,
                "path": str(dest),
                "tensor_count": len(target_names),
                "bytes": dest.stat().st_size,
            }

    # ------------------------------------------------------------------ compare & strength sweep
    @torch.no_grad()
    def compare(
        self,
        prompt: str,
        runner: Callable[[str], dict[str, Any]],
    ) -> dict[str, Any]:
        """Run `prompt` with the current edited weights AND with originals temporarily swapped in.

        The generation lock (`state["live_weights_gate"]` = `server.app.LOCK`, the same lock every
        generation holds) is held for the WHOLE operation: edited run, swap, original run and
        restore. The server runner calls `server.app.generate_stream` directly, so it generates
        under that lock; taking the lock only around the swap would let a concurrent chat run
        beside this one, or see the original weights mid-compare.
        """
        with self._lock:
            held = self._acquire_gate()
            try:
                if not self._backups:
                    edited_res = runner(prompt)
                    return {
                        "prompt": prompt,
                        "has_edits": False,
                        "original": edited_res,
                        "edited": edited_res,
                        "changed": False,
                    }

                # The snapshot copy is charged to the backup budget (TANDEM_LIVE_WEIGHTS_BACKUP_GB)
                # BEFORE the first generation, so an over-budget compare refuses without generating.
                # The snapshot is held from before the first run until the edited state is restored.
                snap_bytes = sum(self._snapshot_nbytes(self.entries[n]) for n in self._backups)
                self._charge(snap_bytes, "compare snapshot")
                try:
                    edited_res = runner(prompt)
                    saved_edited = {name: self._snapshot(self.entries[name]) for name in self._backups}
                    try:
                        for name, bk in self._backups.items():
                            self._restore_snapshot(self.entries[name], bk)
                        orig_res = runner(prompt)
                    finally:
                        restore_errors: list[str] = []
                        for name, snap in saved_edited.items():
                            try:
                                self._restore_snapshot(self.entries[name], snap)
                            except Exception as exc:       # noqa: BLE001 - try every tensor, then raise
                                restore_errors.append(f"{name}: {exc}")
                        if restore_errors:
                            raise RuntimeError("compare: could not restore the edited weights: "
                                               + "; ".join(restore_errors))
                finally:
                    self._release(snap_bytes)

                return {
                    "prompt": prompt,
                    "has_edits": True,
                    "modified_tensors": sorted(self._backups.keys()),
                    "original": orig_res,
                    "edited": edited_res,
                    "changed": orig_res.get("text") != edited_res.get("text"),
                }
            finally:
                self._release_gate(held)

    @torch.no_grad()
    def sweep(
        self,
        name: str,
        prompt: str,
        strengths: list[float],
        runner: Callable[[str], dict[str, Any]],
        *,
        scope: str = "tensor",
        row: int = 0,
        row_end: int | None = None,
    ) -> dict[str, Any]:
        """Sweep a multiplier across `strengths` on `name`, run `prompt` at each, then restore prior state.

        The generation lock is held for the whole sweep (the runner generates under it;
        `apply_edit` re-enters the same lock as a no-op), and the exact pre-sweep state is put
        back in `finally` even when a strength or the runner raises.
        """
        with self._lock:
            e = self._entry(name)
            if len(e.shape) == 1 and scope in ("row", "cell", "block"):
                raise ValueError(f"1-D tensor {name!r} supports scope 'tensor' or 'col', not {scope!r}")
            was_modified = name in self._backups
            held = self._acquire_gate()
            pre = None
            pre_bytes = self._snapshot_nbytes(e)   # exact pre-sweep state (charged before copying)
            charged = False
            rows_out: list[dict[str, Any]] = []
            try:
                self._charge(pre_bytes, "sweep snapshot")
                charged = True
                pre = self._snapshot(e)
                for alpha in strengths:
                    self._restore_snapshot(e, pre)  # reset to pre-sweep before applying alpha
                    if abs(float(alpha) - 1.0) > 1e-7:
                        self.apply_edit(name, op="multiply", scope=scope, value=float(alpha),
                                        row=row, row_end=row_end)
                    res = runner(prompt)
                    rows_out.append({"strength": float(alpha), **res})
            finally:
                # Restore the exact pre-sweep state FIRST, then release the lock exactly once and
                # give the snapshot's budget bytes back. A backup this sweep created is dropped
                # only after the restore succeeded; if the restore raises, the backup stays.
                try:
                    if pre is not None:
                        self._restore_snapshot(e, pre)
                finally:
                    self._release_gate(held)
                    if charged:
                        self._release(pre_bytes)
                if pre is not None and not was_modified:
                    self._drop_backup(name)

            return {"tensor": name, "prompt": prompt, "scope": scope, "results": rows_out}
