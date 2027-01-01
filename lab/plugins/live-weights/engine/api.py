"""HTTP routes for EXL3 Live Weights under `/v1/lab/live-weights/*`.

Mounted by the Lab host (`engine/ext.py`) under the plugin's own prefix; every route needs the
Lab's write rule (`lab_write`):

    GET    /v1/lab/live-weights/status
    GET    /v1/lab/live-weights/tensors          ?q=&layer=&component=&format=&modified=&expert=&limit=&offset=
    GET    /v1/lab/live-weights/tensor           ?name=&row=&col_offset=&col_limit=&preview_h=&preview_w=&bins=
    POST   /v1/lab/live-weights/search           {name, mode, value, value_hi, limit}
    POST   /v1/lab/live-weights/edit             {name, op, scope, value, row, col, row_end, col_end, seed, beam, source_tensor}
    POST   /v1/lab/live-weights/restore          {tensor?, layer?, all?}
    GET    /v1/lab/live-weights/diff
    GET    /v1/lab/live-weights/timeline         ?limit=200
    GET    /v1/lab/live-weights/layers           ?quick=0|1   (default quick=1: no dequant; quick=0: full stats)
    POST   /v1/lab/live-weights/outliers         {layer?, component?, threshold_sigma?, limit?}
    POST   /v1/lab/live-weights/compare          {prompt, system?, max_tokens?, temperature?}
    POST   /v1/lab/live-weights/sweep            {name, prompt, strengths, scope?, row?, row_end?, max_tokens?}
    GET    /v1/lab/live-weights/patches          -> {"patches": [...]} only (no patch_dir; never mkdirs)
    POST   /v1/lab/live-weights/patches/save     {name, description?}
    POST   /v1/lab/live-weights/patches/load     {name}
    DELETE /v1/lab/live-weights/patches/{name}
    POST   /v1/lab/live-weights/export           {path, modified_only?}   path under the export dir only

Caps (engine/live_weights.py): TANDEM_LIVE_WEIGHTS_BACKUP_GB (default 8 GiB; persistent backups plus
temporary compare/sweep/load_patch snapshots), TANDEM_LIVE_WEIGHTS_TIMELINE_MAX (default 2000),
TANDEM_LIVE_WEIGHTS_EXPORT_DIR (default <TANDEM_LIVE_WEIGHTS_DIR>/exports). Over a cap is a
ValueError -> 400 bad_request. Read params are clamped (bins, preview_h/w, col_limit, max_tokens,
beam); numeric body fields reject null, non-finite numbers and JSON booleans. Duplicate tensor
names in a patch are applied once. Full documentation: docs/live-weights.md, shipped with the plugin.
"""

from __future__ import annotations

import hashlib
import math
import sys
import threading
import time
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit

from server.ext import Refusal

PREFIX = "/v1/lab/live-weights"

#: serialises the lazy creation of `state["live_weights"]` (the dashboard asks several weight routes
#: at once on first open; two sessions over one engine would keep separate backups, so an edit
#: through the dropped one could not be diffed or restored through the kept one).
_SESSION_LOCK = threading.Lock()
#: serialises the lazy creation of `state["self_rewrite"]` (one recipe store and run list per engine)
_SR_LOCK = threading.Lock()

#: bounds for read parameters that used to be passed through: a histogram of `bins` floats and a
#: heatmap of preview_h x preview_w floats are allocated per GET /v1/lab/live-weights/tensor.
MAX_BINS = 128
MAX_PREVIEW_H = 64
MAX_PREVIEW_W = 128
MAX_COL_SLICE = 256
MAX_BEAM = 64
MAX_RESPONSE_TOKENS = 2048


class _DemoExpertBank:
    """An expert bank of EXL3 blocks, as `discover_weights` finds one (`blocks`). The demo weights use
    their own container, so this shared module names no engine family."""

    def __init__(self, blocks: dict):
        self.blocks = blocks


def _make_demo_exl3_weights() -> dict[str, Any]:
    """Synthetic 4-layer EXL3 + MoE weight bank for `--fake-engine` testing & UI demos."""
    import torch
    from .live_weights import encode_trellis
    from tools.exl3_linear import EXL3Block

    gen = torch.Generator(device="cpu").manual_seed(2026)

    def _blk(n: int, k: int, kb: int, scale: float = 0.08) -> EXL3Block:
        wi = torch.randn((k, n), generator=gen) * 0.45
        t = encode_trellis(wi, kb, beam=8, passes=1)
        suh = (torch.sign(torch.randn(k, generator=gen)) * scale).clamp(-1, 1).to(torch.float16)
        suh = torch.where(suh == 0, torch.full_like(suh, scale), suh)
        svh = (torch.sign(torch.randn(n, generator=gen)) * scale).clamp(-1, 1).to(torch.float16)
        svh = torch.where(svh == 0, torch.full_like(svh, scale), svh)
        return EXL3Block(t, suh, svh)

    W: dict[str, Any] = {
        "embed_tokens.weight": (torch.randn((256, 128), generator=gen) * 0.04).to(torch.bfloat16),
        "norm.weight": torch.ones(128, dtype=torch.bfloat16),
        "lm_head": _blk(128, 128, 6, scale=0.10),
    }
    for li in range(4):
        p = f"layers.{li}."
        W[p + "input_layernorm.weight"] = torch.ones(128, dtype=torch.bfloat16)
        W[p + "post_attention_layernorm.weight"] = torch.ones(128, dtype=torch.bfloat16)
        W[p + "self_attn.q_proj"] = _blk(128, 128, 4)
        W[p + "self_attn.k_proj"] = _blk(128, 128, 4)
        W[p + "self_attn.v_proj"] = _blk(128, 128, 4)
        W[p + "self_attn.o_proj"] = _blk(128, 128, 4)
        W[p + "linear_attn.dt_bias"] = (torch.randn(16, generator=gen) * 0.1).to(torch.bfloat16)
        W[p + "mlp.gate.weight"] = (torch.randn((4, 128), generator=gen) * 0.05).to(torch.bfloat16)
        W[p + "mlp.shared_expert.gate_proj"] = _blk(128, 128, 35)
        W[p + "mlp.shared_expert.down_proj"] = _blk(128, 128, 35)
        W[p + "mlp.experts.gate_proj"] = _DemoExpertBank({e: _blk(128, 128, 3) for e in range(4)})
        W[p + "mlp.experts.down_proj"] = _DemoExpertBank({e: _blk(128, 128, 3) for e in range(4)})
    return W


def get_session(state: dict[str, Any]):
    """Return (or lazily create) the `LiveWeightsSession` bound to `state['engine']`.

    Creation is serialised by `_SESSION_LOCK`: concurrent first requests (the dashboard asks
    status + tensors + layers at once) must share ONE session, or the dropped one's backups
    make its edits invisible to the kept session's diff/restore.

    The session's gate is `state["live_weights_gate"]` = `server.app.LOCK` (the engine's
    single-sequence generation lock), NOT `state["gate"]` (the HTTP access Gate, which has no
    acquire/release, so passing it made the gate a no-op).
    """
    from .live_weights import LiveWeightsSession, discover_weights

    eng = state.get("engine")
    if eng is None:
        raise Refusal(503, "engine_not_ready", "no model engine is loaded yet")
    with _SESSION_LOCK:
        sess = state.get("live_weights")
        if sess is not None and sess.engine is eng:
            return sess

        # If running `--fake-engine`, lazily attach a compact real EXL3Block demo bank
        if not discover_weights(eng) and type(eng).__name__ == "FakeEngine":
            if not hasattr(eng, "W"):
                eng.W = _make_demo_exl3_weights()

        sess = LiveWeightsSession(
            eng,
            model_name=str(state.get("model") or "tandem-model"),
            gate=state.get("live_weights_gate"),
        )
        state["live_weights"] = sess
        return sess


def _engine_app_module(state: dict[str, Any]):
    """The module that owns the RUNNING engine's STATE / generate_stream / Deadline.

    `server/app.py` is started as `python -u server/app.py`, so the running code is `__main__`.
    `from server import app` then imports app.py a SECOND time as `server.app`, with its own
    (empty) STATE and LOCK; generate_stream reads STATE["engine"] from that wrong dict and raises
    KeyError('engine'), which handle() reported as 404 for every compare/sweep on a real engine.
    Pick the loaded module whose STATE *is* this request's state (the running app), falling back
    to `server.app` for tests/embedders that import the app normally (and monkeypatch it).
    """
    for mod in list(sys.modules.values()):
        if (getattr(mod, "STATE", None) is state
                and hasattr(mod, "generate_stream") and hasattr(mod, "Deadline")):
            return mod
    from server import app as srv_app
    return srv_app


def _one_dim_ids(obj):
    """One row of token ids as a 1-D long tensor, whatever the tokenizer handed back (a mapping, a
    plain tensor or a list).

    The engine's `generate_stream` takes ONE row: the warm-up and the chat path pass
    `tok(...).input_ids[0]`. A `[1, T]` prompt died in the prefill's hash with
    `int() argument must be ... not 'list'` (an empty reply, no JSON) on a real engine.
    """
    import torch

    if hasattr(obj, "input_ids"):
        obj = obj.input_ids
    elif isinstance(obj, dict) or hasattr(obj, "keys"):
        obj = obj["input_ids"]
    if not isinstance(obj, torch.Tensor):
        obj = torch.as_tensor(obj)
    if obj.dim() > 1:
        obj = obj[0]
    return obj.to(dtype=torch.long).reshape(-1)


def _prompt_ids(tok, system: str, prompt: str):
    """The prompt's ids: the model's own chat template when it has one, else the plain ChatML text.

    A served model's template is not Qwen's ChatML (NemoChonk's is Mistral's), so the hand-built
    ChatML string was the wrong prompt for it. Thinking is asked off where the template takes the
    switch: compare/sweep want the answer itself, not a reasoning block that eats the token cap.
    A template that refuses a system role gets the system text in front of the user's message.
    """
    system = system.strip()
    messages = ([{"role": "system", "content": system}] if system else []) + \
               [{"role": "user", "content": prompt}]
    merged = [{"role": "user", "content": (f"{system}\n\n" if system else "") + prompt}]
    apply = getattr(tok, "apply_chat_template", None)
    if apply is not None:
        attempts = (
            (messages, {"return_tensors": "pt", "return_dict": True, "enable_thinking": False}),
            (messages, {"return_tensors": "pt", "return_dict": True}),
            (merged, {"return_tensors": "pt", "return_dict": True}),
        )
        for msgs, kw in attempts:
            try:
                ids = _one_dim_ids(apply(msgs, **kw))
            except Exception:  # noqa: BLE001 - a template may refuse a role or an argument; try the next
                continue
            if ids.numel() > 0:
                return ids
    sys_part = f"<|im_start|>system\n{system}<|im_end|>\n" if system else ""
    full = f"{sys_part}<|im_start|>user\n{prompt}<|im_end|>\n<|im_start|>assistant\n"
    return _one_dim_ids(tok(full, add_special_tokens=False, return_tensors="pt"))


def _eos_ids(tok, state: dict[str, Any]) -> set[int]:
    """The end tokens the chat path stops at (`server/app.py` `eos_ids`): the tokenizer's and the
    config's, each an id or a list of ids."""
    out: set[int] = set()
    for t in (getattr(tok, "eos_token_id", None), state.get("cfg_eos")):
        if isinstance(t, int):
            out.add(t)
        elif isinstance(t, (list, tuple)):
            out.update(int(x) for x in t)
    return out or {0}


def get_self_rewrite(state: dict[str, Any]):
    """Return (or lazily create) the `SelfRewriteEngine` bound to `get_session(state)`.

    Creation is serialised like the session's (`_SR_LOCK`): two first requests must share ONE
    engine, or two recipe stores and run lists would answer each other differently.
    """
    from .self_rewrite import SelfRewriteEngine

    sess = get_session(state)
    with _SR_LOCK:
        sr = state.get("self_rewrite")
        if sr is not None and sr.session is sess:
            return sr
        sr = SelfRewriteEngine(sess)
        state["self_rewrite"] = sr
        return sr


def _make_prompt_runner(state: dict[str, Any], *, system: str = "", max_tokens: int = 96, temperature: float = 0.0):
    """Build a prompt runner closure for `compare` and `sweep` using the loaded engine."""

    def _run(prompt: str) -> dict[str, Any]:
        t0 = time.perf_counter()
        tok = state.get("tok")
        eng = state.get("engine")
        if tok is None or eng is None:
            raise Refusal(503, "engine_not_ready", "tokenizer or engine is not ready")

        # If running on FakeEngine, compute a deterministic response that reflects live EXL3 edits
        if type(eng).__name__ == "FakeEngine":
            sess = get_session(state)
            sig = "baseline"
            delta_norm = 0.0
            if sess._backups:
                h = hashlib.sha256()
                for n in sorted(sess._backups.keys()):
                    e = sess.entries[n]
                    cur = sess._read_matrix(e)
                    orig = sess._read_original_matrix(e)
                    d = cur - orig
                    delta_norm += float(d.square().mean().sqrt().item())
                    h.update(f"{n}:{delta_norm:.6f}".encode())
                sig = h.hexdigest()[:8]
            from server import fake_engine as fe
            is_modified = delta_norm > 1e-9
            # Deterministic loop/truncation simulation on FakeEngine so Self-Rewrite
            # recipes demonstrate genuine baseline-vs-edited holdout gate improvement.
            low_p = prompt.lower()
            if not is_modified and any(k in low_p for k in ("stop immediately", "without repeating", "1-line bash")):
                text = "Wait let me double check... wait let me think again... wait let me verify..."
            elif is_modified and any(k in low_p for k in ("stop immediately", "without repeating", "1-line bash")):
                if "3x + 7 = 28" in low_p:
                    text = "x = 7. [EXL3 self-rewrite]"
                elif "exl3" in low_p:
                    text = "1. Lower VRAM. 2. Fast trellis decode. 3. High bpw fidelity with EXL3."
                else:
                    text = "find src/ -name '*.py' | wc -l"
            else:
                base_text = fe._plain(prompt if not is_modified else f"{prompt} [lw:{sig}]")
                if is_modified:
                    text = f"{base_text} [EXL3 live delta RMSE={delta_norm:.4f}, {len(sess._backups)} modified]"
                else:
                    text = base_text
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            return {
                "text": text[: max(32, max_tokens * 5)],
                "tokens": min(max_tokens, max(1, len(text.split()))),
                "elapsed_ms": round(elapsed_ms, 2),
            }

        # Real TandemEngine generation via the RUNNING app module's generate_stream (see
        # _engine_app_module: the app is __main__ when started as `python -u server/app.py`).
        # The caller (LiveWeightsSession.compare/sweep) holds the generation lock
        # (state["live_weights_gate"], the running app's LOCK) for the whole swap/generate/restore,
        # so this runs as the engine's own single sequence. temperature goes through a Sampler:
        # the 0.26.0 signature is generate_stream(prompt, max_new, eos, think, conv_id, deadline,
        # pen, pstop, sampler, lpr, on_prefill, ...) -- there is NO `temperature=` keyword.
        # `prompt` is ONE row of ids on the engine's device (a [1, T] prompt crashed the prefill's
        # hash on a real engine); the prompt itself comes from the model's own chat template.
        from engine.sample import Sampler

        srv_app = _engine_app_module(state)
        sampler = Sampler(temperature=float(temperature))
        ids = _prompt_ids(tok, system, prompt)
        device = state.get("device")
        if device:
            ids = ids.to(device)
        eos = _eos_ids(tok, state)
        cap = max(1, min(int(max_tokens), 512))
        gen = srv_app.generate_stream(
            ids,
            cap,
            eos,
            None,
            None,
            srv_app.Deadline(60.0),
            sampler=sampler,
        )
        out_ids: list[int] = []
        for item in gen:
            if isinstance(item, int):
                out_ids.append(item)
            elif isinstance(item, (list, tuple)) and item and isinstance(item[0], int):
                out_ids.extend(int(x) for x in item)
            elif isinstance(item, dict) and "token" in item:
                out_ids.append(int(item["token"]))
        text = tok.decode(out_ids, skip_special_tokens=True)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        return {
            "text": text,
            "tokens": len(out_ids),
            "elapsed_ms": round(elapsed_ms, 2),
        }

    return _run


def _qint(qs: dict[str, list[str]], key: str, default: int | None = None) -> int | None:
    vals = qs.get(key)
    if not vals or vals[0] == "":
        return default
    try:
        return int(vals[0])
    except ValueError as exc:
        raise Refusal(400, "bad_request", f"{key} must be an integer") from exc


def _qbool(qs: dict[str, list[str]], key: str, default: bool = False) -> bool:
    vals = qs.get(key)
    if not vals:
        return default
    return vals[0].lower() in ("1", "true", "yes", "on")


def _qclamp(qs: dict[str, list[str]], key: str, default: int, lo: int, hi: int) -> int:
    v = _qint(qs, key, default)
    return max(lo, min(hi, default if v is None else v))


def _bi(body: dict[str, Any], key: str, default: int | None = None) -> int:
    """A JSON integer field; missing -> default, explicit null or anything non-integer -> 400."""
    if key not in body:
        if default is None:
            raise Refusal(400, "bad_request", f"{key} is required")
        return int(default)
    v = body[key]
    if v is None:
        raise Refusal(400, "bad_request", f"{key} must not be null")
    if isinstance(v, bool):
        raise Refusal(400, "bad_request", f"{key} must be an integer, not a boolean")
    try:
        return int(v)
    except (TypeError, ValueError) as exc:
        raise Refusal(400, "bad_request", f"{key} must be an integer") from exc


def _bf(body: dict[str, Any], key: str, default: float | None = None) -> float:
    """A JSON number field; missing -> default, explicit null / non-number / non-finite -> 400."""
    if key not in body:
        if default is None:
            raise Refusal(400, "bad_request", f"{key} is required")
        return float(default)
    v = body[key]
    if v is None:
        raise Refusal(400, "bad_request", f"{key} must not be null")
    if isinstance(v, bool):
        raise Refusal(400, "bad_request", f"{key} must be a number, not a boolean")
    try:
        val = float(v)
    except (TypeError, ValueError) as exc:
        raise Refusal(400, "bad_request", f"{key} must be a number") from exc
    if not math.isfinite(val):
        raise Refusal(400, "bad_request", f"{key} must be finite")
    return val


#: the routes handle() answers; checked BEFORE get_session() so an unknown path with no engine
#: loaded is a 404 (not 503) and creates no session. DELETE patches/{name} has a variable last part.
_READ_ROUTES = {
    ("GET", ("status",)), ("GET", ("tensors",)), ("GET", ("tensor",)),
    ("GET", ("diff",)), ("GET", ("timeline",)), ("GET", ("layers",)), ("GET", ("patches",)),
    ("POST", ("search",)), ("POST", ("outliers",)),
}
_WRITE_ROUTES = {
    ("POST", ("edit",)), ("POST", ("restore",)), ("POST", ("compare",)), ("POST", ("sweep",)),
    ("POST", ("patches", "save")), ("POST", ("patches", "load")), ("POST", ("export",)),
    ("POST", ("clip",)),
}


_SR_READ = {("GET", ("status",)), ("GET", ("recipes",)), ("GET", ("workload",)), ("GET", ("runs",))}
_SR_WRITE = {("POST", ("recipes",)), ("POST", ("recipes", "duplicate")),
             ("POST", ("workload", "config")), ("POST", ("workload", "add")),
             ("POST", ("workload", "clear")), ("POST", ("probe",)), ("POST", ("run",))}


def _route_known(method: str, rest: list[str]) -> bool:
    key = (method, tuple(rest))
    if key in _READ_ROUTES or key in _WRITE_ROUTES:
        return True
    if method == "DELETE" and len(rest) == 2 and rest[0] == "patches":
        return True
    if rest and rest[0] == "self-rewrite":          # the Self-Rewriting routes (their own block)
        sub = tuple(rest[1:])
        if (method, sub) in _SR_READ or (method, sub) in _SR_WRITE:
            return True
        if len(sub) == 2 and sub[0] == "recipes" and method in ("GET", "DELETE"):
            return True
        return len(sub) == 2 and sub[0] == "workload" and method == "DELETE"
    return False


def handle(state: dict[str, Any], method: str, rest: list[str], raw_path: str, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    """Dispatch `/v1/lab/live-weights/<rest>` and return `(status, json_body)`."""
    qs = parse_qs(urlsplit(raw_path).query)
    if not _route_known(method, rest):
        raise Refusal(404, "not_found", f"no route {method} {PREFIX}/{'/'.join(rest)}")
    sess = get_session(state)

    try:
        if method == "GET" and rest == ["status"]:
            return 200, sess.status()

        if method == "GET" and rest == ["tensors"]:
            return 200, sess.list_tensors(
                q=(qs.get("q") or [""])[0],
                layer=_qint(qs, "layer"),
                component=(qs.get("component") or [None])[0] or None,
                fmt=(qs.get("format") or [None])[0] or None,
                modified_only=_qbool(qs, "modified"),
                expert_id=_qint(qs, "expert"),
                limit=min(2000, max(1, _qint(qs, "limit", 500) or 500)),
                offset=max(0, _qint(qs, "offset", 0) or 0),
            )

        if method == "GET" and rest == ["tensor"]:
            name = (qs.get("name") or [""])[0]
            if not name:
                raise Refusal(400, "bad_request", "missing required query parameter 'name'")
            return 200, sess.inspect_tensor(
                name,
                row=_qint(qs, "row", 0) or 0,
                col_offset=_qint(qs, "col_offset", 0) or 0,
                col_limit=_qclamp(qs, "col_limit", 64, 1, MAX_COL_SLICE),
                preview_h=_qclamp(qs, "preview_h", 48, 1, MAX_PREVIEW_H),
                preview_w=_qclamp(qs, "preview_w", 64, 1, MAX_PREVIEW_W),
                bins=_qclamp(qs, "bins", 32, 2, MAX_BINS),
            )

        if method == "POST" and rest == ["search"]:
            name = str(body.get("name") or "")
            if not name:
                raise Refusal(400, "bad_request", "name is required")
            return 200, sess.search_values(
                name,
                mode=str(body.get("mode") or "abs_gt"),
                value=_bf(body, "value", 0.1),
                value_hi=_bf(body, "value_hi") if body.get("value_hi") is not None else None,
                limit=min(500, max(1, _bi(body, "limit", 100))),
            )

        if method == "POST" and rest == ["edit"]:
            name = str(body.get("name") or "")
            op = str(body.get("op") or "")
            if not name or not op:
                raise Refusal(400, "bad_request", "name and op are required")
            beam_v = None if body.get("beam") is None else max(1, min(MAX_BEAM, _bi(body, "beam")))
            return 200, sess.apply_edit(
                name,
                op=op,
                scope=str(body.get("scope") or "tensor"),
                value=_bf(body, "value", 1.0),
                row=_bi(body, "row", 0),
                col=_bi(body, "col", 0),
                row_end=_bi(body, "row_end") if body.get("row_end") is not None else None,
                col_end=_bi(body, "col_end") if body.get("col_end") is not None else None,
                seed=_bi(body, "seed") if body.get("seed") is not None else None,
                beam=beam_v,
                source_tensor=str(body["source_tensor"]) if body.get("source_tensor") else None,
            )

        if method == "POST" and rest == ["clip"]:
            name = str(body.get("name") or "")
            if not name:
                raise Refusal(400, "bad_request", "name is required")
            factor = body.get("factor", 15.0)
            if isinstance(factor, bool) or not isinstance(factor, (int, float)):
                raise Refusal(400, "bad_request", "factor must be a number")
            beam_v = None if body.get("beam") is None else max(1, min(MAX_BEAM, _bi(body, "beam")))
            return 200, sess.clip_above_median(name, factor=float(factor), beam=beam_v)

        if method == "POST" and rest == ["restore"]:
            return 200, sess.restore(
                tensor=str(body["tensor"]) if body.get("tensor") else None,
                layer=_bi(body, "layer") if body.get("layer") is not None else None,
                all_tensors=bool(body.get("all", False)),
            )

        if method == "GET" and rest == ["diff"]:
            return 200, sess.diff()

        if method == "GET" and rest == ["timeline"]:
            return 200, sess.timeline(limit=min(500, max(1, _qint(qs, "limit", 200) or 200)))

        if method == "GET" and rest == ["layers"]:
            # quick by default: a read must not dequantize every tensor; full stats only on quick=0
            return 200, sess.layer_tracks(quick=_qbool(qs, "quick", True))

        if method == "POST" and rest == ["outliers"]:
            return 200, sess.outlier_scan(
                layer=_bi(body, "layer") if body.get("layer") is not None else None,
                component=str(body["component"]) if body.get("component") else None,
                threshold_sigma=_bf(body, "threshold_sigma", 5.0),
                limit=min(200, max(1, _bi(body, "limit", 50))),
            )

        if method == "POST" and rest == ["compare"]:
            prompt = str(body.get("prompt") or "").strip()
            if not prompt:
                raise Refusal(400, "bad_request", "prompt is required")
            runner = _make_prompt_runner(
                state,
                system=str(body.get("system") or ""),
                max_tokens=min(MAX_RESPONSE_TOKENS, max(1, _bi(body, "max_tokens", 96))),
                temperature=_bf(body, "temperature", 0.0),
            )
            return 200, sess.compare(prompt, runner)

        if method == "POST" and rest == ["sweep"]:
            name = str(body.get("name") or "")
            prompt = str(body.get("prompt") or "").strip()
            strengths = body.get("strengths")
            if not name or not prompt or not isinstance(strengths, list) or not strengths:
                raise Refusal(400, "bad_request", "name, prompt, and non-empty strengths list are required")
            if len(strengths) > 12:
                raise Refusal(400, "bad_request", "at most 12 sweep strengths allowed")
            try:
                strength_values = []
                for x in strengths:
                    if x is None or isinstance(x, bool):
                        raise ValueError("not a number")
                    v = float(x)
                    if not math.isfinite(v):
                        raise ValueError("not finite")
                    strength_values.append(v)
            except (TypeError, ValueError) as exc:
                raise Refusal(400, "bad_request", "strengths must be finite numbers") from exc
            runner = _make_prompt_runner(
                state,
                system=str(body.get("system") or ""),
                max_tokens=min(MAX_RESPONSE_TOKENS, max(1, _bi(body, "max_tokens", 64))),
                temperature=_bf(body, "temperature", 0.0),
            )
            return 200, sess.sweep(
                name,
                prompt,
                strength_values,
                runner,
                scope=str(body.get("scope") or "tensor"),
                row=_bi(body, "row", 0),
                row_end=_bi(body, "row_end") if body.get("row_end") is not None else None,
            )

        if method == "GET" and rest == ["patches"]:
            return 200, sess.list_patches()

        if method == "POST" and rest == ["patches", "save"]:
            pname = str(body.get("name") or "").strip()
            if not pname:
                raise Refusal(400, "bad_request", "patch name is required")
            return 200, sess.save_patch(pname, description=str(body.get("description") or ""))

        if method == "POST" and rest == ["patches", "load"]:
            pname = str(body.get("name") or "").strip()
            if not pname:
                raise Refusal(400, "bad_request", "patch name is required")
            return 200, sess.load_patch(pname)

        if method == "DELETE" and len(rest) == 2 and rest[0] == "patches":
            return 200, sess.delete_patch(unquote(rest[1]))

        if method == "POST" and rest == ["export"]:
            out_path = str(body.get("path") or "").strip()
            if not out_path:
                raise Refusal(400, "bad_request", "export path is required")
            return 200, sess.export_safetensors(out_path, modified_only=bool(body.get("modified_only", True)))

        # ---- Self-Rewriting & Declarative Recipes (/v1/lab/live-weights/self-rewrite/*) ----
        if rest and rest[0] == "self-rewrite":
            sr = get_self_rewrite(state)
            sub = rest[1:]

            if method == "GET" and sub == ["status"]:
                return 200, sr.status()

            if method == "GET" and sub == ["recipes"]:
                return 200, {"recipes": sr.recipes.list_recipes()}

            if method == "GET" and len(sub) == 2 and sub[0] == "recipes":
                return 200, sr.recipes.get_recipe(unquote(sub[1]))

            if method == "POST" and sub == ["recipes"]:
                return 200, {"ok": True, "recipe": sr.recipes.save_recipe(body)}

            if method == "POST" and sub == ["recipes", "duplicate"]:
                src_id = str(body.get("src_id") or "").strip()
                new_id = str(body.get("new_id") or "").strip()
                if not src_id or not new_id:
                    raise Refusal(400, "bad_request", "src_id and new_id are required")
                rec = sr.recipes.duplicate_recipe(
                    src_id, new_id, name=str(body.get("name") or "") or None
                )
                return 200, {"ok": True, "recipe": rec}

            if method == "DELETE" and len(sub) == 2 and sub[0] == "recipes":
                return 200, sr.recipes.delete_recipe(unquote(sub[1]))

            if method == "GET" and sub == ["workload"]:
                outcome = (qs.get("outcome") or [None])[0] or None
                limit = min(200, max(1, _qint(qs, "limit", 100) or 100))
                return 200, {
                    "summary": sr.workload.summary(),
                    "items": sr.workload.list_items(outcome=outcome, limit=limit),
                }

            if method == "POST" and sub == ["workload", "config"]:
                return 200, {"ok": True, "summary": sr.workload.set_enabled(bool(body.get("enabled", False)))}

            if method == "POST" and sub == ["workload", "add"]:
                prompt = str(body.get("prompt") or "").strip()
                if not prompt:
                    raise Refusal(400, "bad_request", "prompt is required")
                item = sr.workload.record_chat(
                    prompt=prompt,
                    response=str(body.get("response") or ""),
                    outcome=str(body.get("outcome") or "manual_bad"),
                    reference=str(body.get("reference") or ""),
                    tags=[str(t) for t in (body.get("tags") or ["manual"])],
                    force=True,
                )
                return 200, {"ok": True, "item": item, "summary": sr.workload.summary()}

            if method == "POST" and sub == ["workload", "clear"]:
                cleared = sr.workload.clear()
                return 200, {"ok": True, "cleared": cleared, "summary": sr.workload.summary()}

            if method == "DELETE" and len(sub) == 2 and sub[0] == "workload":
                try:
                    sid = int(sub[1])
                except ValueError as exc:
                    raise Refusal(400, "bad_request", "workload sample id must be an integer") from exc
                deleted = sr.workload.delete_item(sid)
                return 200, {"ok": deleted, "summary": sr.workload.summary()}

            if method == "POST" and sub == ["probe"]:
                good_texts = [str(x) for x in (body.get("good_texts") or []) if str(x).strip()]
                bad_texts = [str(x) for x in (body.get("bad_texts") or []) if str(x).strip()]
                layers = [int(x) for x in body["layers"]] if isinstance(body.get("layers"), list) else None
                res = sr.read_hidden_states(good_texts, bad_texts, layers=layers)
                res.pop("_directions", None)
                return 200, res

            if method == "POST" and sub == ["run"]:
                rid = str(body.get("recipe_id") or "").strip()
                if not rid:
                    raise Refusal(400, "bad_request", "recipe_id is required")
                overrides = body.get("overrides") if isinstance(body.get("overrides"), dict) else None
                gate_ov = overrides.get("gate") if isinstance((overrides or {}).get("gate"), dict) else {}
                runner = _make_prompt_runner(
                    state,
                    system=str(body.get("system") or ""),
                    max_tokens=min(MAX_RESPONSE_TOKENS, max(1, _bi(gate_ov, "max_tokens", 96))),
                    temperature=0.0,
                )
                res = sr.run_recipe(
                    rid,
                    runner,
                    overrides=overrides,
                    custom_samples=body.get("custom_samples") if isinstance(body.get("custom_samples"), list) else None,
                    dry_run=bool(body.get("dry_run", False)),
                )
                return 200, res

            if method == "GET" and sub == ["runs"]:
                limit = min(64, max(1, _qint(qs, "limit", 30) or 30))
                return 200, {"runs": sr.list_runs(limit=limit)}

    except Refusal:
        raise
    except KeyError as exc:
        raise Refusal(404, "not_found", str(exc)) from exc
    except FileNotFoundError as exc:
        raise Refusal(404, "not_found", str(exc)) from exc
    except ValueError as exc:
        raise Refusal(400, "bad_request", str(exc)) from exc
    except TimeoutError as exc:
        raise Refusal(409, "busy", str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - a bug must answer JSON, never drop the socket
        # Anything else (a TypeError in the prefill, a CUDA error) escaped to the HTTP handler,
        # which closed the connection: the client saw an empty reply and no reason. The session's
        # compare/sweep already put the weights and the generation lock back in their `finally`.
        import traceback
        print(f"[live-weights] {method} {PREFIX}/{'/'.join(rest)} failed:\n{traceback.format_exc()}",
              flush=True)
        raise Refusal(500, "internal_error",
                      f"live weights failed: {type(exc).__name__}: {exc}") from exc

    raise Refusal(404, "not_found", f"no route {method} {PREFIX}/{'/'.join(rest)}")
