"""Self-Rewriting LLM Engine & Declarative Recipe Registry for TandemEngine.

Implements the closed-loop, gradient-free self-rewriting framework from:
  - Project: https://www.jiajunfan.com/projects/self-rewriting/
  - Paper:   https://arxiv.org/abs/2611.21885 ("Language Models Can Rewrite Their Own Weights", Fan et al., 2026)

Design goals:
  1. Zero extra VRAM and zero dependency on Conductor: uses a tiny opt-in in-memory
     ring buffer (~200 KB) fed by regular `/v1/chat/completions` traffic (or manual
     prompt pairs / built-in diagnostic suites).
  2. Declarative, editable JSON Recipes: 4 built-in templates (read-only, forkable via Duplicate
     & Edit) plus full CRUD for custom user recipes. The edit operators are fixed by the recipe;
     the model does not reason about which edit to make (see `read_hidden_states` for what the
     "hidden-state" step really computes).
  3. Hard safety rails (Sec. 2.3 of arXiv:2611.21885):
       - Never edits `embed_tokens`, final `norm`, or `lm_head`.
       - Every candidate is evaluated via a paired seeded test on practice examples,
         then checked once on a reserved holdout slice never seen during selection.
       - Automatically rolls back bit-for-bit on holdout regression (auto-withdraw).
       - Accepted edits are saved as standard reversible EXL3 Patches.
"""

from __future__ import annotations

import copy
import fnmatch
import hashlib
import json
import math
import os
import re
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlsplit

import torch

from .live_weights import LiveWeightsSession

PAPER_URL = "https://arxiv.org/abs/2611.21885"
PROJECT_URL = "https://www.jiajunfan.com/projects/self-rewriting/"

#: a run generates once per example for the baseline, once per practice example per candidate value
#: and once per holdout example; a run that would generate more than this is refused before it
#: generates (it holds the engine's generation lock for its whole duration).
MAX_EVAL_GENERATIONS = 96
MAX_PROBE_TEXTS = 64
MAX_TEXT_CHARS = 2000


def _env_flag(name: str, legacy: str) -> bool:
    """An opt-in switch from the environment. `serve.env` renames every `QWEN38_*` variable to
    `TANDEM_ENGINE_*`, so the `TANDEM_LIVE_WEIGHTS_*` name is the one an install can set; the
    legacy name still counts for embedders that export it directly."""
    return any(os.environ.get(key, "").strip() == "1" for key in (name, legacy))


def _clean_url(value: Any) -> str:
    """A recipe's paper/reference link: an http(s) URL or nothing (the dashboard renders it as an
    `href`; a `javascript:` link would run in the reader's session)."""
    s = str(value or "").strip()
    if not s:
        return ""
    parts = urlsplit(s)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise ValueError(f"a recipe link must be an http(s) URL, got {s!r}")
    return s


#: name fragments of output projections across the families TandemEngine serves (Qwen/LFM:
#: `o_proj`, `down_proj`; NemoChonk: `smqa_wo`, `gdp_wo`, `moe_down`, `dense_w2`, `shared_w2`)
_OUTPUT_HINTS = ("o_proj", "down_proj", "out_proj", "smqa_wo", "gdp_wo", "moe_down",
                 "dense_w2", "shared_w2")
#: the same, as globs, for the built-in recipes' target patterns
_OUTPUT_GLOBS = ("*o_proj*", "*down_proj*", "*smqa_wo*", "*gdp_wo*", "*moe_down*",
                 "*dense_w2*", "*shared_w2*")


def _is_output_projection(name: str) -> bool:
    low = name.lower()
    return any(h in low for h in _OUTPUT_HINTS)


def _hash_vec(text: str, dim: int) -> torch.Tensor:
    """A deterministic unit vector of `dim` seeded by the text: the proxy's stand-in for an
    embedding of it."""
    h = hashlib.sha256(text.encode("utf-8")).digest()
    seed = int.from_bytes(h[:8], "little") % (2 ** 31 - 1)
    g = torch.Generator(device="cpu").manual_seed(seed)
    v = torch.randn(dim, generator=g)
    return v / (v.norm() + 1e-8)


def _separation(mat: torch.Tensor, good_texts: list[str], bad_texts: list[str]):
    """(separation norm, cosine similarity, unit direction) of the weight-conditioned response
    `mat @ _hash_vec(text, K)` between the good and the bad texts."""
    _, K = mat.shape
    g_mean = torch.stack([mat @ _hash_vec(t, K) for t in good_texts]).mean(dim=0)
    b_mean = torch.stack([mat @ _hash_vec(t, K) for t in bad_texts]).mean(dim=0)
    diff = b_mean - g_mean
    sep = float(diff.norm().item())
    denom = float(g_mean.norm().item() * b_mean.norm().item()) + 1e-8
    cos = float((g_mean @ b_mean).item() / denom)
    return sep, cos, diff / (sep + 1e-8)


def _bounded_int(value: Any, what: str, lo: int, hi: int, default: int) -> int:
    """An integer within [lo, hi]; a missing or empty value takes `default`; out of range is an error
    (a saved recipe or a run override that asks for more than the bounds is refused, not clamped)."""
    if value is None or value == "":
        return default
    if isinstance(value, bool) or (isinstance(value, float) and value != int(value)):
        raise ValueError(f"{what} must be an integer")
    try:
        n = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{what} must be an integer") from exc
    if not lo <= n <= hi:
        raise ValueError(f"{what} must be between {lo} and {hi}, got {n}")
    return n


def _bounded_float(value: Any, what: str, lo: float, hi: float, default: float) -> float:
    """A finite number within [lo, hi]; a missing or empty value takes `default`."""
    if value is None or value == "":
        return default
    if isinstance(value, bool):
        raise ValueError(f"{what} must be a number, not a boolean")
    try:
        x = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{what} must be a number") from exc
    if not math.isfinite(x) or not lo <= x <= hi:
        raise ValueError(f"{what} must be a finite number between {lo} and {hi}, got {x!r}")
    return x

_RECIPE_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")

# Safety rails from Sec. 2.3 of arXiv:2611.21885
def is_blocked_tensor(name: str) -> bool:
    """Return True if `name` is a protected boundary tensor (embeddings, final norm, lm_head)."""
    low = name.lower()
    if "embed_tokens" in low or "wte" in low or "tok_embeddings" in low:
        return True
    if "lm_head" in low or low.endswith(".output") or low == "output.weight":
        return True
    # Final norm (not inside layers.N.*)
    if re.match(r"^(?:model\.)?(?:final_)?(?:layer)?norm(?:\.weight|\.bias)?$", low):
        return True
    return False


# ---------------------------------------------------------------------- Built-in Recipes (Fan et al., 2026)

BUILTIN_RECIPES: list[dict[str, Any]] = [
    {
        "id": "gdn_dt_bias_loop_fix",
        "name": "Loop & Truncation Fix (GDN dt_bias Shift)",
        "builtin": True,
        "category": "thinking-loops",
        "summary": (
            "Sweeps uniform positive shifts on Gated DeltaNet linear-attention `dt_bias` "
            "vectors (exact, 0 EXL3 quantization error). Matches the paper's +6.6 pt edit "
            "that stops runaway thinking loops."
        ),
        "paper_url": PAPER_URL,
        "reference_url": PROJECT_URL,
        "min_params_b": 2,
        "tags": ["exact", "gdn", "loops", "paper-default"],
        "signal": {
            "source": "auto",  # auto | workload | manual | builtin_suite
            "good_outcomes": ["ok", "manual_good"],
            "bad_outcomes": ["truncated", "looped", "manual_bad"],
            "max_examples": 24,
        },
        "target": {
            # dt_bias only: when a model has none, the output-projection fallback below covers it
            "tensor_patterns": ["*dt_bias*", "*linear_attn*bias*"],
            "layer_min": 0,
            "layer_max": None,
            "fallback_to_output_proj": True,
        },
        "operation": {
            "kind": "shift_dense",  # shift_dense | ablate_direction | clip_outliers | scale_svh | agentic_loop
            "values": [0.25, 0.5, 0.75],
            "top_k_layers": None,  # None = all matching layers
        },
        "gate": {
            "holdout_ratio": 0.34,
            "min_holdout_delta": 0.01,
            "max_regressions": 0,
            "max_tokens": 96,
            "auto_save_patch": True,
            "auto_withdraw_on_fail": True,
        },
    },
    {
        "id": "contrastive_direction_ablation",
        "name": "Failure-Direction Ablation (W - a u u^T W)",
        "builtin": True,
        "category": "hidden-state",
        "summary": (
            "Applies each layer's output matrix to a hash-seeded vector of the finished vs. "
            "failed/looped workload answers (a deterministic proxy, not the model's hidden "
            "states), ranks the layers by that separation, and weakens the rank-1 direction "
            "in the top layer's attention & MLP output matrices."
        ),
        "paper_url": PAPER_URL,
        "reference_url": PROJECT_URL,
        "min_params_b": 4,
        "tags": ["hidden-states", "rank-1", "exl3-requant", "paper-default"],
        "signal": {
            "source": "auto",
            "good_outcomes": ["ok", "manual_good"],
            "bad_outcomes": ["truncated", "looped", "error", "manual_bad"],
            "max_examples": 24,
        },
        "target": {
            "tensor_patterns": ["*self_attn.o_proj*", "*down_proj*", "*smqa_wo*", "*gdp_wo*",
                                "*moe_down*", "*dense_w2*", "*shared_w2*"],
            "layer_min": 0,
            "layer_max": None,
            "fallback_to_output_proj": True,
        },
        "operation": {
            "kind": "ablate_direction",
            "values": [0.05, 0.1, 0.2],
            "top_k_layers": 1,
        },
        "gate": {
            "holdout_ratio": 0.34,
            "min_holdout_delta": 0.01,
            "max_regressions": 0,
            "max_tokens": 96,
            "auto_save_patch": True,
            "auto_withdraw_on_fail": True,
        },
    },
    {
        "id": "outlier_row_repair",
        "name": "Outlier & Damaged-Row Repair",
        "builtin": True,
        "category": "repair",
        "summary": (
            "Scans output matrices for corrupted/extreme weight rows (high max/std ratio) "
            "and clips outliers to ±sigma*std without needing original weights — reproduces "
            "the paper's self-repair experiment."
        ),
        "paper_url": PAPER_URL,
        "reference_url": PROJECT_URL,
        "min_params_b": 2,
        "tags": ["repair", "outliers", "safety", "paper-default"],
        "signal": {
            "source": "auto",
            "good_outcomes": ["ok", "manual_good"],
            "bad_outcomes": ["truncated", "looped", "error", "manual_bad"],
            "max_examples": 16,
        },
        "target": {
            "tensor_patterns": ["*down_proj*", "*o_proj*", "*smqa_wo*", "*gdp_wo*", "*moe_down*",
                                "*dense_w2*", "*shared_w2*"],
            "layer_min": 0,
            "layer_max": None,
            "fallback_to_output_proj": True,
        },
        "operation": {
            "kind": "clip_outliers",
            "values": [6.0, 4.5, 3.5],  # sigma thresholds to test
            "top_k_layers": 2,
        },
        "gate": {
            "holdout_ratio": 0.34,
            "min_holdout_delta": 0.0,
            "max_regressions": 0,
            "max_tokens": 96,
            "auto_save_patch": True,
            "auto_withdraw_on_fail": True,
        },
    },
    {
        "id": "agentic_self_rewrite",
        "name": "Recipe Loop: shift + rank-1 ablation (fixed operators)",
        "builtin": True,
        "category": "agentic",
        "summary": (
            "Closed-loop recipe in the spirit of arXiv:2611.21885: ranks layers with the "
            "weight-conditioned proxy, applies the recipe's fixed shift/ablation edits across "
            "its candidate values, runs paired practice A/B tests, and submits only if the "
            "reserved holdout gate passes. The model does not choose the edit itself (no "
            "agentic reasoning, no pass budget in this implementation)."
        ),
        "paper_url": PAPER_URL,
        "reference_url": PROJECT_URL,
        "min_params_b": 27,
        "tags": ["agentic", "27B+", "closed-loop", "paper-default"],
        "signal": {
            "source": "auto",
            "good_outcomes": ["ok", "manual_good"],
            "bad_outcomes": ["truncated", "looped", "error", "manual_bad"],
            "max_examples": 24,
        },
        "target": {
            "tensor_patterns": ["*dt_bias*", "*self_attn.o_proj*", "*down_proj*", "*smqa_wo*",
                                "*gdp_wo*", "*moe_down*"],
            "layer_min": 0,
            "layer_max": None,
            "fallback_to_output_proj": True,
        },
        "operation": {
            "kind": "agentic_loop",
            "values": [0.08, 0.15, 0.5],
            "top_k_layers": 2,
            "max_passes": 12,
        },
        "gate": {
            "holdout_ratio": 0.34,
            "min_holdout_delta": 0.01,
            "max_regressions": 0,
            "max_tokens": 96,
            "auto_save_patch": True,
            "auto_withdraw_on_fail": True,
        },
    },
]


BUILTIN_DIAGNOSTIC_SUITE: list[dict[str, Any]] = [
    {
        "prompt": "Compute 17 * 24 and state only the final integer.",
        "reference": "408",
        "outcome": "manual_good",
        "response": "17 * 24 = 408.",
        "tags": ["math", "concise"],
    },
    {
        "prompt": "Explain in two sentences why binary search is O(log n).",
        "reference": "log",
        "outcome": "manual_good",
        "response": "Binary search halves the search interval on every comparison, so at most log2(n) steps are needed.",
        "tags": ["cs", "concise"],
    },
    {
        "prompt": "Fix this Python bug: `def avg(xs): return sum(xs)/len(xs)` when `xs` is empty.",
        "reference": "0",
        "outcome": "manual_good",
        "response": "Return 0.0 if `not xs` before dividing by `len(xs)`.",
        "tags": ["code"],
    },
    {
        "prompt": "Solve for x: 3x + 7 = 28. Stop immediately after giving x.",
        "reference": "7",
        "outcome": "truncated",
        "response": "Let me double check... wait let me re-verify 28 - 7 = 21... wait let me check again...",
        "tags": ["math", "loop-prone"],
    },
    {
        "prompt": "List 3 benefits of EXL3 quantization without repeating yourself.",
        "reference": "EXL3",
        "outcome": "looped",
        "response": "1. Lower VRAM. 2. Lower VRAM. 3. Lower VRAM. Let me revise: 1. Lower VRAM...",
        "tags": ["loop-prone"],
    },
    {
        "prompt": "Write a 1-line bash command to count .py files under src/.",
        "reference": "find",
        "outcome": "truncated",
        "response": "Wait, should I use find or fd or ls? Let me think again about find vs fd...",
        "tags": ["code", "loop-prone"],
    },
]


# ---------------------------------------------------------------------- Zero-VRAM Workload Ring Buffer

@dataclass
class WorkloadSample:
    id: int
    ts: float
    prompt: str
    response: str
    outcome: str  # ok | truncated | looped | error | manual_good | manual_bad
    finish_reason: str = ""
    tokens: int = 0
    argloop: bool = False
    reference: str = ""
    tags: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "ts": self.ts,
            "prompt": self.prompt,
            "response": self.response,
            "outcome": self.outcome,
            "finish_reason": self.finish_reason,
            "tokens": self.tokens,
            "argloop": self.argloop,
            "reference": self.reference,
            "tags": list(self.tags),
        }


class WorkloadBuffer:
    """Tiny opt-in ring buffer (~200 KB max, 0 VRAM) capturing chat outcomes for Self-Rewriting."""

    def __init__(self, *, max_items: int = 200, enabled: bool | None = None):
        if enabled is None:
            enabled = _env_flag("TANDEM_LIVE_WEIGHTS_CAPTURE", "QWEN38_LIVE_WEIGHTS_CAPTURE")
        self._lock = threading.RLock()
        self._enabled = bool(enabled)
        self._max_items = max(16, int(max_items))
        self._items: deque[WorkloadSample] = deque(maxlen=self._max_items)
        self._next_id = 1

    @property
    def enabled(self) -> bool:
        return self._enabled

    def set_enabled(self, enabled: bool) -> dict[str, Any]:
        with self._lock:
            self._enabled = bool(enabled)
            return self.summary()

    def record_chat(
        self,
        *,
        prompt: str,
        response: str,
        finish_reason: str = "stop",
        tokens: int = 0,
        argloop: bool = False,
        force: bool = False,
        outcome: str | None = None,
        reference: str = "",
        tags: list[str] | None = None,
    ) -> dict[str, Any] | None:
        """Passively record a completed chat turn when capture is enabled (or `force=True`)."""
        with self._lock:
            if not self._enabled and not force:
                return None
            p = (prompt or "").strip()[:2000]
            r = (response or "").strip()[:2000]
            if not p:
                return None
            if outcome is None:
                if argloop:
                    outcome = "looped"
                elif finish_reason == "length":
                    outcome = "truncated"
                elif finish_reason in ("error", "abandoned", "refused"):
                    outcome = "error"
                else:
                    outcome = "ok"
            item = WorkloadSample(
                id=self._next_id,
                ts=time.time(),
                prompt=p,
                response=r,
                outcome=outcome,
                finish_reason=finish_reason,
                tokens=int(tokens),
                argloop=bool(argloop),
                reference=(reference or "").strip()[:500],
                tags=list(tags or []),
            )
            self._next_id += 1
            self._items.append(item)
            return item.to_dict()

    def list_items(self, *, outcome: str | None = None, limit: int = 100) -> list[dict[str, Any]]:
        with self._lock:
            out = list(self._items)
            if outcome:
                out = [x for x in out if x.outcome == outcome]
            return [x.to_dict() for x in reversed(out[-limit:])]

    def delete_item(self, sample_id: int) -> bool:
        with self._lock:
            before = len(self._items)
            self._items = deque((x for x in self._items if x.id != sample_id), maxlen=self._max_items)
            return len(self._items) < before

    def clear(self) -> int:
        with self._lock:
            n = len(self._items)
            self._items.clear()
            return n

    def summary(self) -> dict[str, Any]:
        with self._lock:
            counts: dict[str, int] = {}
            for x in self._items:
                counts[x.outcome] = counts.get(x.outcome, 0) + 1
            return {
                "enabled": self._enabled,
                "count": len(self._items),
                "max_items": self._max_items,
                "counts": counts,
            }


# ---------------------------------------------------------------------- Declarative Recipe Store

def _validate_recipe(recipe: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(recipe, dict):
        raise ValueError("recipe must be a JSON object")
    rid = str(recipe.get("id") or "").strip()
    if not _RECIPE_ID_RE.match(rid):
        raise ValueError(f"invalid recipe id {rid!r}: use letters, digits, ., _, -")
    name = str(recipe.get("name") or "").strip()
    if not name:
        raise ValueError("recipe requires a non-empty name")
    if len(name) > 120:
        raise ValueError("recipe name takes at most 120 characters")
    op = recipe.get("operation") or {}
    if not isinstance(op, dict):
        raise ValueError("operation must be a JSON object")
    kind = str(op.get("kind") or "")
    valid_kinds = ("shift_dense", "ablate_direction", "clip_outliers", "scale_svh", "scale_suh", "agentic_loop")
    if kind not in valid_kinds:
        raise ValueError(f"unsupported operation.kind {kind!r}; expected one of {valid_kinds}")
    vals = op.get("values")
    if not isinstance(vals, list) or not vals:
        raise ValueError("operation.values must be a non-empty list of numbers")
    if len(vals) > 8:
        raise ValueError("operation.values takes at most 8 candidate values")
    clean_vals: list[float] = []
    for v in vals:
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(float(v)):
            raise ValueError("operation.values must be finite numbers")
        clean_vals.append(float(v))

    sig = recipe.get("signal") or {}
    tgt = recipe.get("target") or {}
    gate = recipe.get("gate") or {}
    if not isinstance(sig, dict) or not isinstance(tgt, dict) or not isinstance(gate, dict):
        raise ValueError("signal, target and gate must be JSON objects")
    for key in ("good_outcomes", "bad_outcomes"):
        if not isinstance(sig.get(key, []), list):
            raise ValueError(f"signal.{key} must be a list")
    if not isinstance(recipe.get("tags", []), list):
        raise ValueError("tags must be a list")
    patterns = tgt.get("tensor_patterns") or list(_OUTPUT_GLOBS[:2])
    if not isinstance(patterns, list) or not patterns:
        raise ValueError("target.tensor_patterns must be a non-empty list")
    if len(patterns) > 16 or any(not isinstance(p, str) or not p.strip() or len(p) > 128
                                 for p in patterns):
        raise ValueError("target.tensor_patterns takes at most 16 glob patterns of 1..128 characters")
    layer_min = _bounded_int(tgt.get("layer_min"), "target.layer_min", 0, 100000, 0)
    layer_max = None if tgt.get("layer_max") in (None, "") else _bounded_int(
        tgt["layer_max"], "target.layer_max", 0, 100000, 0)
    if layer_max is not None and layer_max < layer_min:
        raise ValueError("target.layer_max must not be below target.layer_min")
    holdout_ratio = _bounded_float(gate.get("holdout_ratio"), "gate.holdout_ratio", 0.1, 0.6, 0.34)
    min_holdout_delta = _bounded_float(gate.get("min_holdout_delta"), "gate.min_holdout_delta",
                                       -1.0, 1.0, 0.01)

    return {
        "id": rid,
        "name": name,
        "builtin": False,
        "category": str(recipe.get("category") or "custom")[:40],
        "summary": str(recipe.get("summary") or "").strip()[:2000],
        "paper_url": _clean_url(recipe.get("paper_url")),
        "reference_url": _clean_url(recipe.get("reference_url")),
        "min_params_b": _bounded_int(recipe.get("min_params_b"), "min_params_b", 0, 100000, 2),
        "tags": [str(t)[:40] for t in (recipe.get("tags") or ["custom"])][:16],
        "signal": {
            "source": str(sig.get("source") or "auto"),
            "good_outcomes": [str(x) for x in (sig.get("good_outcomes") or ["ok", "manual_good"])][:16],
            "bad_outcomes": [str(x) for x in (sig.get("bad_outcomes") or ["truncated", "looped", "error", "manual_bad"])][:16],
            "max_examples": _bounded_int(sig.get("max_examples"), "signal.max_examples", 2, 64, 24),
        },
        "target": {
            "tensor_patterns": [str(p) for p in patterns],
            "layer_min": layer_min,
            "layer_max": layer_max,
            "fallback_to_output_proj": bool(tgt.get("fallback_to_output_proj", True)),
        },
        "operation": {
            "kind": kind,
            "values": clean_vals,
            "top_k_layers": None if op.get("top_k_layers") in (None, "") else _bounded_int(
                op["top_k_layers"], "operation.top_k_layers", 1, 64, 1),
            **({"max_passes": _bounded_int(op.get("max_passes"), "operation.max_passes", 1, 40, 12)}
               if kind == "agentic_loop" else {}),
        },
        "gate": {
            "holdout_ratio": holdout_ratio,
            "min_holdout_delta": min_holdout_delta,
            "max_regressions": _bounded_int(gate.get("max_regressions"), "gate.max_regressions", 0, 64, 0),
            "max_tokens": _bounded_int(gate.get("max_tokens"), "gate.max_tokens", 16, 1024, 96),
            "auto_save_patch": bool(gate.get("auto_save_patch", True)),
            "auto_withdraw_on_fail": bool(gate.get("auto_withdraw_on_fail", True)),
        },
    }


class RecipeStore:
    """Built-in read-only paper recipes + user-editable JSON custom recipes on disk."""

    def __init__(self, recipes_dir: str | Path | None = None):
        default_dir = Path(
            os.environ.get("TANDEM_LIVE_WEIGHTS_RECIPES")
            or os.environ.get("QWEN38_LIVE_WEIGHTS_RECIPES")
            # the Lab's own directory: the plugin's data lives beside the Lab's state
            or os.path.join(os.environ.get("TANDEM_LAB_DIR") or os.path.expanduser("~/.tandem/lab"),
                            "live-weights", "recipes")
        )
        self.recipes_dir = Path(recipes_dir) if recipes_dir is not None else default_dir
        self._lock = threading.RLock()
        self._builtins = {r["id"]: copy.deepcopy(r) for r in BUILTIN_RECIPES}

    def _custom_path(self, rid: str) -> Path:
        if not _RECIPE_ID_RE.match(rid):
            raise ValueError(f"invalid recipe id: {rid!r}")
        return self.recipes_dir / f"{rid}.json"

    def list_recipes(self) -> list[dict[str, Any]]:
        with self._lock:
            items = [copy.deepcopy(r) for r in BUILTIN_RECIPES]
            if self.recipes_dir.exists():
                for p in sorted(self.recipes_dir.glob("*.json")):
                    try:
                        data = json.loads(p.read_text(encoding="utf-8"))
                        data["builtin"] = False
                        items.append(data)
                    except Exception:
                        continue
            return items

    def get_recipe(self, rid: str) -> dict[str, Any]:
        with self._lock:
            if rid in self._builtins:
                return copy.deepcopy(self._builtins[rid])
            p = self._custom_path(rid)
            if p.exists():
                data = json.loads(p.read_text(encoding="utf-8"))
                data["builtin"] = False
                return data
            raise KeyError(f"unknown recipe: {rid}")

    def save_recipe(self, recipe: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            clean = _validate_recipe(recipe)
            if clean["id"] in self._builtins:
                raise ValueError(
                    f"built-in recipe {clean['id']!r} is read-only; duplicate it with a new id to customize"
                )
            self.recipes_dir.mkdir(parents=True, exist_ok=True)
            self._custom_path(clean["id"]).write_text(
                json.dumps(clean, indent=2) + "\n", encoding="utf-8"
            )
            return clean

    def duplicate_recipe(self, src_id: str, new_id: str, name: str | None = None) -> dict[str, Any]:
        with self._lock:
            base = self.get_recipe(src_id)
            base["id"] = new_id
            base["builtin"] = False
            base["name"] = (name or f"{base['name']} (Custom)").strip()
            tags = [t for t in base.get("tags", []) if t != "paper-default"]
            if "custom" not in tags:
                tags.append("custom")
            base["tags"] = tags
            return self.save_recipe(base)

    def delete_recipe(self, rid: str) -> dict[str, Any]:
        with self._lock:
            if rid in self._builtins:
                raise ValueError(f"cannot delete built-in recipe {rid!r}")
            p = self._custom_path(rid)
            if not p.exists():
                raise KeyError(f"unknown custom recipe: {rid}")
            p.unlink()
            return {"ok": True, "deleted": rid}


# ---------------------------------------------------------------------- Hidden-State Probe & Self-Rewrite Engine

def _grade_answer(text: str, *, reference: str = "", max_tokens: int = 96) -> dict[str, Any]:
    """Deterministic local grader matching the paper's completion + loop-free + reference signals."""
    t = (text or "").strip()
    words = t.split()
    n_tok = len(words)
    # Detect simple n-gram repetition loops
    looped = False
    if n_tok >= 12:
        trigrams = [tuple(words[i : i + 3]) for i in range(len(words) - 2)]
        if trigrams and (len(set(trigrams)) / len(trigrams)) < 0.55:
            looped = True
    truncated = (not t) or ("wait let me" in t.lower() and "..." in t) or (n_tok >= max_tokens and not t.endswith((".", "!", "?", "`", ")")))
    ref_ok = True
    if reference:
        ref_ok = reference.lower() in t.lower()
    score = 0.0
    if t and not truncated:
        score += 0.4
    if t and not looped:
        score += 0.3
    if ref_ok:
        score += 0.3
    return {
        "score": round(score, 4),
        "finished": bool(t and not truncated),
        "loop_free": bool(t and not looped),
        "ref_match": bool(ref_ok),
    }


class SelfRewriteEngine:
    """Closed-loop Self-Rewriting orchestrator layered cleanly on top of `LiveWeightsSession`."""

    def __init__(
        self,
        session: LiveWeightsSession,
        *,
        recipes_dir: str | Path | None = None,
        workload: WorkloadBuffer | None = None,
    ):
        self.session = session
        self.recipes = RecipeStore(recipes_dir=recipes_dir)
        self.workload = workload or WorkloadBuffer()
        self._lock = threading.RLock()
        self._runs: deque[dict[str, Any]] = deque(maxlen=64)
        self._next_run_id = 1
        self._active_snapshot_bytes = 0           # the run snapshot's bytes charged to the budget

    def status(self) -> dict[str, Any]:
        return {
            "paper_url": PAPER_URL,
            "project_url": PROJECT_URL,
            "recipes_count": len(self.recipes.list_recipes()),
            "runs_count": len(self._runs),
            "workload": self.workload.summary(),
            "blocked_rules": ["embed_tokens", "final_norm", "lm_head"],
            "probe_method": "weight_conditioned_proxy",
            "note": ("recipes apply fixed edit operators chosen by the recipe; the layer diagnosis "
                     "is a weight-conditioned proxy, not the model's hidden states; a run holds "
                     "the engine's generation lock for its whole duration"),
            "max_eval_generations": MAX_EVAL_GENERATIONS,
        }

    # ------------------------------------------------------------------ Weight-conditioned layer proxy
    @torch.no_grad()
    def read_hidden_states(
        self,
        good_texts: list[str],
        bad_texts: list[str],
        *,
        layers: list[int] | None = None,
    ) -> dict[str, Any]:
        """Rank the layers by how differently they respond to `good_texts` and `bad_texts`.

        A proxy, not hidden states: a layer's output matrix is applied to a hash-seeded unit vector
        of each text (`_separation`), so the result is deterministic and depends on the weights and
        the text, not on the model's activations. Returns per-layer separation norm, cosine
        similarity and the unit direction `u` of the layer's representative output matrix.
        """
        if not good_texts or not bad_texts:
            raise ValueError("read_hidden_states requires non-empty good_texts and bad_texts")
        good_texts = [str(t)[:MAX_TEXT_CHARS] for t in list(good_texts)[:MAX_PROBE_TEXTS]]
        bad_texts = [str(t)[:MAX_TEXT_CHARS] for t in list(bad_texts)[:MAX_PROBE_TEXTS]]

        avail_layers = sorted({e.layer for e in self.session.entries.values() if e.layer is not None})
        target_layers = [l for l in avail_layers if layers is None or l in layers]
        if not target_layers:
            raise ValueError("no layers discovered in loaded model")

        layer_results: list[dict[str, Any]] = []
        directions: dict[int, torch.Tensor] = {}

        for li in target_layers:
            ref = self._representative(li)
            if ref is None:
                continue
            sep_norm, cos, u = _separation(self.session._read_matrix(ref), good_texts, bad_texts)
            directions[li] = u
            outs = [e.name for e in self.session.entries.values()
                    if e.layer == li and not is_blocked_tensor(e.name) and len(e.shape) == 2
                    and _is_output_projection(e.name)]
            layer_results.append({
                "layer": li,
                "hidden_dim": int(ref.shape[0]),
                "separation_norm": round(sep_norm, 6),
                "cosine_sim": round(cos, 6),
                "output_tensors": outs or [ref.name],
                "representative": ref.name,
            })

        layer_results.sort(key=lambda r: r["separation_norm"], reverse=True)
        if not layer_results:
            raise ValueError(
                "the layer proxy found no 2-D weight in any layer of this model; a recipe that "
                "needs the layer diagnosis cannot run here. Duplicate the recipe and choose a "
                "dense shift or an exact scale with target patterns this model has")
        return {
            "ok": True,
            "method": "weight_conditioned_proxy",
            "note": ("no hidden-state hooks: each layer's output matrix is applied to a hash-seeded "
                     "unit vector of the text, so the separation and the direction are a "
                     "deterministic proxy, not the model's hidden states"),
            "good_count": len(good_texts),
            "bad_count": len(bad_texts),
            "top_layer": layer_results[0]["layer"] if layer_results else None,
            "layers": layer_results,
            "_directions": directions,  # internal tensor map stripped in JSON API responses
        }

    def _representative(self, li: int):
        """A 2-D entry of layer `li` that stands for the layer's output: one whose name says output
        projection (`_OUTPUT_HINTS`), else the first 2-D entry. None when the layer has none."""
        cands = [e for e in self.session.entries.values()
                 if e.layer == li and not is_blocked_tensor(e.name) and len(e.shape) == 2]
        for e in cands:
            if _is_output_projection(e.name):
                return e
        return cands[0] if cands else None

    def _tensor_directions(self, good_texts: list[str], bad_texts: list[str],
                           names: list[str]) -> dict[str, torch.Tensor]:
        """The proxy direction of each named 2-D tensor, in that tensor's own output dimension:
        what the rank-1 ablation of that tensor weakens."""
        good_texts = [str(t)[:MAX_TEXT_CHARS] for t in list(good_texts)[:MAX_PROBE_TEXTS]]
        bad_texts = [str(t)[:MAX_TEXT_CHARS] for t in list(bad_texts)[:MAX_PROBE_TEXTS]]
        out: dict[str, torch.Tensor] = {}
        for name in names:
            e = self.session.entries.get(name)
            if e is None or len(e.shape) != 2:
                continue
            out[name] = _separation(self.session._read_matrix(e), good_texts, bad_texts)[2]
        return out

    # ------------------------------------------------------------------ Target matching
    def _resolve_targets(self, recipe: dict[str, Any], *, preferred_layers: list[int] | None = None) -> list[str]:
        tgt = recipe["target"]
        patterns = tgt["tensor_patterns"]
        lmin = int(tgt.get("layer_min") or 0)
        lmax = tgt.get("layer_max")
        # a layer-less tensor (`mtp.*`, the embedding, the final norm) is outside every layer bound:
        # with bounds or probe layers set it is never a target (it would otherwise slip through)
        bounded = lmin > 0 or lmax is not None or preferred_layers is not None

        def in_bounds(e) -> bool:
            if e.layer is None:
                return not bounded
            if e.layer < lmin:
                return False
            if lmax is not None and e.layer > int(lmax):
                return False
            return preferred_layers is None or e.layer in preferred_layers

        matched: list[str] = []
        for name, e in self.session.entries.items():
            if is_blocked_tensor(name):
                continue
            if not in_bounds(e):
                continue
            if any(fnmatch.fnmatch(name, pat) for pat in patterns):
                matched.append(name)

        if not matched and tgt.get("fallback_to_output_proj", True):
            for name, e in self.session.entries.items():
                if is_blocked_tensor(name) or e.layer is None:
                    continue
                if not in_bounds(e):
                    continue
                if _is_output_projection(name):
                    matched.append(name)
        return sorted(matched)

    # ------------------------------------------------------------------ Dataset selection
    def _resolve_dataset(
        self,
        recipe: dict[str, Any],
        custom_samples: list[dict[str, Any]] | None = None,
    ) -> tuple[str, list[dict[str, Any]]]:
        sig = recipe["signal"]
        src = sig.get("source", "auto")
        max_n = max(2, min(64, int(sig.get("max_examples") or 24)))
        if custom_samples:
            clean: list[dict[str, Any]] = []
            for s in custom_samples[:max_n]:
                if not isinstance(s, dict) or not str(s.get("prompt") or "").strip():
                    raise ValueError("each custom sample needs a non-empty prompt")
                clean.append({
                    "prompt": str(s["prompt"]).strip()[:MAX_TEXT_CHARS],
                    "response": str(s.get("response") or "")[:MAX_TEXT_CHARS],
                    "outcome": str(s.get("outcome") or "manual_bad"),
                    "reference": str(s.get("reference") or "")[:500],
                })
            return "manual", clean
        if src in ("workload", "auto"):
            items = self.workload.list_items(limit=max_n)
            if len(items) >= 4:
                return "workload", items
        return "builtin_suite", copy.deepcopy(BUILTIN_DIAGNOSTIC_SUITE[:max_n])

    # ------------------------------------------------------------------ Snapshot helpers for safe candidate testing
    def _snapshot_backups(self) -> dict[str, Any]:
        """Capture the currently modified tensors (the run's baseline) with the session's own CPU
        snapshot helper, charged to the backup budget like a compare/sweep snapshot."""
        snap: dict[str, Any] = {}
        charged = 0
        for name in list(self.session._backups.keys()):
            e = self.session.entries[name]
            nbytes = self.session._snapshot_nbytes(e)
            self.session._charge(nbytes, "self-rewrite snapshot")
            charged += nbytes
            snap[name] = self.session._snapshot(e)
        self._active_snapshot_bytes = charged
        return snap

    def _restore_snapshot(self, snap: dict[str, Any]) -> None:
        """Restore the session to `snap`: tensors the run touched go back to their original through
        the session (their backups dropped), tensors modified before the run get their snapshot."""
        for name in list(self.session._backups.keys()):
            if name not in snap:
                self.session.restore(tensor=name)
        for name, bk in snap.items():
            self.session._restore_snapshot(self.session.entries[name], bk)

    # ------------------------------------------------------------------ Main Closed-Loop Recipe Runner
    @torch.no_grad()
    def run_recipe(
        self,
        recipe_id: str,
        runner: Callable[[str], dict[str, Any]],
        *,
        overrides: dict[str, Any] | None = None,
        custom_samples: list[dict[str, Any]] | None = None,
        dry_run: bool = False,
    ) -> dict[str, Any]:
        """Execute a Self-Rewrite recipe with paired practice sweep + reserved holdout gate.

        The whole run holds the session lock and the engine's generation lock (the same lock
        compare/sweep take, `state["live_weights_gate"]`): the runner generates under it and the
        weights are swapped under it, so no chat and no other weights request runs beside a
        candidate. A lock that cannot be taken within 30 s raises TimeoutError (HTTP 409 busy) and
        nothing has changed. Other weights reads wait for the run to end.
        """
        recipe = self.recipes.get_recipe(recipe_id)
        if overrides:
            for sect in ("signal", "target", "operation", "gate"):
                if isinstance(overrides.get(sect), dict):
                    recipe[sect].update(overrides[sect])
            recipe = _validate_recipe(recipe)      # an override is bounded like a saved recipe
        with self.session._lock:
            held = self.session._acquire_gate()
            try:
                return self._run_recipe(recipe, runner, custom_samples=custom_samples,
                                        dry_run=dry_run)
            finally:
                charged = getattr(self, "_active_snapshot_bytes", 0)
                if charged:
                    self._active_snapshot_bytes = 0
                    self.session._release(charged)
                self.session._release_gate(held)

    @torch.no_grad()
    def _run_recipe(
        self,
        recipe: dict[str, Any],
        runner: Callable[[str], dict[str, Any]],
        *,
        custom_samples: list[dict[str, Any]] | None = None,
        dry_run: bool = False,
    ) -> dict[str, Any]:
        """The run itself; the caller holds the session lock and the generation lock."""
        with self._lock:
            t0 = time.perf_counter()
            source_used, samples = self._resolve_dataset(recipe, custom_samples)
            if len(samples) < 2:
                raise ValueError("need at least 2 examples (practice + holdout) to run self-rewrite")

            # Deterministic split into practice & reserved holdout (paper Sec. 2.2 / E.9)
            holdout_ratio = float(recipe["gate"]["holdout_ratio"])
            n_holdout = max(1, min(len(samples) - 1, int(round(len(samples) * holdout_ratio))))
            practice = samples[:-n_holdout]
            holdout = samples[-n_holdout:]

            sig = recipe["signal"]
            good_set = set(sig.get("good_outcomes") or ["ok", "manual_good"])
            bad_set = set(sig.get("bad_outcomes") or ["truncated", "looped", "error", "manual_bad"])
            good_texts = [s["prompt"] + "\n" + s.get("response", "") for s in samples if s.get("outcome") in good_set]
            bad_texts = [s["prompt"] + "\n" + s.get("response", "") for s in samples if s.get("outcome") in bad_set]
            if not good_texts:
                good_texts = [samples[0]["prompt"]]
            if not bad_texts:
                bad_texts = [samples[-1]["prompt"]]

            trace: list[str] = []
            trace.append(
                f"Loaded recipe '{recipe['name']}' (source={source_used}, practice={len(practice)}, holdout={len(holdout)})."
            )

            # Step 1: layer diagnosis (used by ablate_direction & agentic_loop)
            op = recipe["operation"]
            kind = op["kind"]
            n_eval = len(samples) + len(op["values"]) * len(practice) + len(holdout)
            if n_eval > MAX_EVAL_GENERATIONS:
                raise ValueError(
                    f"this run would generate {n_eval} times (the cap is {MAX_EVAL_GENERATIONS}); "
                    "lower signal.max_examples or operation.values")
            probe_public: dict[str, Any] | None = None
            directions: dict[int, torch.Tensor] = {}
            preferred_layers: list[int] | None = None
            if kind in ("ablate_direction", "agentic_loop"):
                probe = self.read_hidden_states(good_texts, bad_texts)
                directions = probe.pop("_directions", {})
                probe_public = probe
                top_k = op.get("top_k_layers") or 1
                preferred_layers = [r["layer"] for r in probe["layers"][:top_k]]
                top_sep = probe["layers"][0]["separation_norm"] if probe["layers"] else 0.0
                trace.append(
                    f"Weight-conditioned proxy ranked top layer(s) {preferred_layers} "
                    f"(max separation={top_sep:.4f}; not real hidden states)."
                )
            elif kind == "clip_outliers":
                scan = self.session.outlier_scan(threshold_sigma=min(op["values"]), limit=32)
                top_k = op.get("top_k_layers") or 2
                outlier_layers = []
                for hit in scan.get("outliers", []):
                    li = self.session.entries[hit["tensor"]].layer
                    if li is not None and li not in outlier_layers:
                        outlier_layers.append(li)
                if outlier_layers:
                    preferred_layers = outlier_layers[:top_k]
                trace.append(f"Outlier scan found {len(scan.get('outliers', []))} candidate tensor(s).")

            targets = self._resolve_targets(recipe, preferred_layers=preferred_layers)
            if not targets:
                raise ValueError("no editable (non-blocked) tensors matched recipe target patterns")
            trace.append(f"Resolved {len(targets)} safe target tensor(s): {', '.join(targets[:4])}{'...' if len(targets) > 4 else ''}.")
            if kind in ("ablate_direction", "agentic_loop"):
                # the rank-1 ablation weakens, in each target tensor, the direction in that
                # tensor's own output dimension
                directions = self._tensor_directions(good_texts, bad_texts, targets)

            # Step 2: Baseline evaluation on practice & reserved holdout
            max_tok = int(recipe["gate"]["max_tokens"])

            def _eval_set(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
                out = []
                for it in items:
                    res = runner(it["prompt"])
                    g = _grade_answer(res.get("text", ""), reference=it.get("reference", ""), max_tokens=max_tok)
                    out.append({"prompt": it["prompt"], "text": res.get("text", ""), **g})
                return out

            base_snap = self._snapshot_backups()
            base_practice = _eval_set(practice)
            base_holdout = _eval_set(holdout)
            base_p_score = sum(x["score"] for x in base_practice) / len(base_practice)
            base_h_score = sum(x["score"] for x in base_holdout) / len(base_holdout)
            trace.append(f"Baseline scores: practice={base_p_score:.3f}, holdout={base_h_score:.3f}.")

            # Helper to apply one candidate value
            def _apply_candidate(val: float) -> list[dict[str, Any]]:
                edits_applied: list[dict[str, Any]] = []
                for name in targets:
                    e = self.session.entries[name]
                    if kind == "shift_dense":
                        r = self.session.apply_edit(name, op="add", scope="tensor", value=val)
                        edits_applied.append(r["edit"])
                    elif kind in ("scale_svh", "scale_suh"):
                        r = self.session.apply_edit(name, op=kind, scope="tensor", value=val)
                        edits_applied.append(r["edit"])
                    elif kind == "clip_outliers":
                        r = self.session.clip_outliers(name, sigma=val)
                        if r.get("edit"):
                            edits_applied.append(r["edit"])
                    elif kind == "ablate_direction":
                        u = directions.get(name)
                        if u is None and e.layer is not None:
                            u = directions.get(e.layer)
                        if u is not None and u.numel() == e.shape[0]:
                            r = self.session.ablate_direction(name, u, alpha=val)
                            edits_applied.append(r["edit"])
                    elif kind == "agentic_loop":
                        # Agentic strategy: exact shift on 1D dense biases, rank-1 ablation on 2D outputs
                        if len(e.shape) == 1 or e.shape[1] == 1:
                            r = self.session.apply_edit(name, op="add", scope="tensor", value=val)
                            edits_applied.append(r["edit"])
                        else:
                            u = directions.get(name)
                            if u is None and e.layer is not None:
                                u = directions.get(e.layer)
                            if u is not None and u.numel() == e.shape[0]:
                                r = self.session.ablate_direction(name, u, alpha=min(0.25, val))
                                edits_applied.append(r["edit"])
                return edits_applied

            # Step 3: Paired practice sweep over candidate values
            candidates: list[dict[str, Any]] = []
            best_cand: dict[str, Any] | None = None
            for val in op["values"]:
                self._restore_snapshot(base_snap)
                edits = _apply_candidate(float(val))
                cand_practice = _eval_set(practice)
                p_score = sum(x["score"] for x in cand_practice) / len(cand_practice)
                p_delta = p_score - base_p_score
                improved = sum(1 for a, b in zip(base_practice, cand_practice) if b["score"] > a["score"])
                regressed = sum(1 for a, b in zip(base_practice, cand_practice) if b["score"] < a["score"])
                c_rec = {
                    "value": float(val),
                    "edits_count": len(edits),
                    "practice_score": round(p_score, 4),
                    "practice_delta": round(p_delta, 4),
                    "improved": improved,
                    "regressed": regressed,
                }
                candidates.append(c_rec)
                trace.append(
                    f"Candidate value={val}: practice={p_score:.3f} (delta={p_delta:+.3f}, +{improved}/-{regressed})."
                )
                if best_cand is None or c_rec["practice_delta"] > best_cand["practice_delta"]:
                    best_cand = c_rec

            # Step 4: One-shot Reserved Holdout Gate on best candidate
            self._restore_snapshot(base_snap)
            assert best_cand is not None
            applied_edits = _apply_candidate(best_cand["value"])
            cand_holdout = _eval_set(holdout)
            h_score = sum(x["score"] for x in cand_holdout) / len(cand_holdout)
            h_delta = h_score - base_h_score
            h_improved = sum(1 for a, b in zip(base_holdout, cand_holdout) if b["score"] > a["score"])
            h_regressed = sum(1 for a, b in zip(base_holdout, cand_holdout) if b["score"] < a["score"])

            min_delta = float(recipe["gate"]["min_holdout_delta"])
            max_reg = int(recipe["gate"]["max_regressions"])
            passed_gate = (h_delta >= min_delta) and (h_regressed <= max_reg) and len(applied_edits) > 0

            patch_saved: str | None = None
            verdict = "accepted" if passed_gate else "withdrawn"
            if dry_run:
                self._restore_snapshot(base_snap)
                verdict = "dry_run_pass" if passed_gate else "dry_run_fail"
                trace.append(f"Dry-run complete (holdout delta={h_delta:+.3f}); restored baseline weights.")
            elif passed_gate:
                if recipe["gate"].get("auto_save_patch", True):
                    pname = f"sr-{recipe['id'][:24]}-{self._next_run_id}"
                    self.session.save_patch(
                        pname,
                        description=f"Self-Rewrite '{recipe['name']}' val={best_cand['value']} holdout_delta={h_delta:+.3f}",
                    )
                    patch_saved = pname
                trace.append(
                    f"Holdout gate PASSED (delta={h_delta:+.3f}, +{h_improved}/-{h_regressed}). "
                    + (f"Saved EXL3 patch '{patch_saved}'." if patch_saved else "Kept live in memory.")
                )
            else:
                if recipe["gate"].get("auto_withdraw_on_fail", True):
                    self._restore_snapshot(base_snap)
                trace.append(
                    f"Holdout gate FAILED (delta={h_delta:+.3f} < {min_delta:+.3f} or regressions={h_regressed} > {max_reg}). "
                    "Auto-withdrew edit and restored baseline weights bit-for-bit."
                )

            run_rec = {
                "id": self._next_run_id,
                "ts": time.time(),
                "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                "recipe_id": recipe["id"],
                "recipe_name": recipe["name"],
                "operation_kind": kind,
                "source": source_used,
                "verdict": verdict,
                "passed_gate": passed_gate,
                "best_value": best_cand["value"],
                "targets": targets,
                "baseline": {
                    "practice_score": round(base_p_score, 4),
                    "holdout_score": round(base_h_score, 4),
                },
                "holdout": {
                    "score": round(h_score, 4),
                    "delta": round(h_delta, 4),
                    "improved": h_improved,
                    "regressed": h_regressed,
                    "pairs": [
                        {
                            "prompt": a["prompt"],
                            "before": a["text"],
                            "after": b["text"],
                            "before_score": a["score"],
                            "after_score": b["score"],
                        }
                        for a, b in zip(base_holdout, cand_holdout)
                    ],
                },
                "candidates": candidates,
                "probe": probe_public,
                "patch_saved": patch_saved,
                "trace": trace,
            }
            self._next_run_id += 1
            self._runs.append(run_rec)
            return run_rec

    def list_runs(self, *, limit: int = 30) -> list[dict[str, Any]]:
        with self._lock:
            return list(reversed(list(self._runs)[-limit:]))
