"""Live Weights as a Lab plugin, engine side: the routes, the health line and the optional chat watch.

The Lab host loads this module inside the running engine and calls `start(host)`. The plugin is a
deep extension: when it is enabled it imports the engine's own modules (the EXL3 block type, the
sampler, the running app's `generate_stream`), so its manifest pins the engine version and the host
reports an import failure as a load error. Nothing is patched, so enabling and disabling are hot.

Routes (every one needs the Lab's write rule, `lab_write`):

    GET    /v1/lab/live-weights/status
    GET    /v1/lab/live-weights/tensors      GET  /v1/lab/live-weights/tensor
    POST   /v1/lab/live-weights/search       POST /v1/lab/live-weights/edit
    POST   /v1/lab/live-weights/restore      GET  /v1/lab/live-weights/diff
    GET    /v1/lab/live-weights/timeline     GET  /v1/lab/live-weights/layers
    POST   /v1/lab/live-weights/outliers     POST /v1/lab/live-weights/compare
    POST   /v1/lab/live-weights/sweep        GET  /v1/lab/live-weights/patches
    POST   /v1/lab/live-weights/patches/save POST /v1/lab/live-weights/patches/load
    DELETE /v1/lab/live-weights/patches/{name}
    POST   /v1/lab/live-weights/export       POST /v1/lab/live-weights/clip
    GET    /v1/lab/live-weights/self-rewrite/{status,recipes,workload,runs}
    POST   /v1/lab/live-weights/self-rewrite/{recipes,recipes/duplicate,workload/config,
                                              workload/add,workload/clear,probe,run}
    GET|DELETE /v1/lab/live-weights/self-rewrite/recipes/{id}
    DELETE /v1/lab/live-weights/self-rewrite/workload/{id}

With TANDEM_LAB_LW_WATCH_CHAT=1 the plugin also owns the engine's `plan` hook, the only way to hear
when a request finishes, and feeds the self-rewrite workload from every chat turn. The Lab then
refuses a second plugin that owns `plan`.
"""

from __future__ import annotations

import os

#: the plugin's own modules (`live_weights`, `self_rewrite`, `api`) import as siblings of this one
__path__ = [os.path.dirname(os.path.abspath(__file__))]

EXT_API = "3.4"
NAME = "live-weights"
VERSION = "0.1.0"
HOT = True

PREFIX = "/v1/lab/live-weights/"
WRITE_RULE = "lab_write"
WATCH_ENV = "TANDEM_LAB_LW_WATCH_CHAT"
KNOBS = [WATCH_ENV, "TANDEM_LIVE_WEIGHTS_DIR", "TANDEM_LIVE_WEIGHTS_BACKUP_GB",
         "TANDEM_LIVE_WEIGHTS_TIMELINE_MAX", "TANDEM_LIVE_WEIGHTS_EXPORT_DIR",
         "TANDEM_LIVE_WEIGHTS_RECIPES"]
_JSON = {"Content-Type": "application/json", "Cache-Control": "no-store"}


def start(host):
    # the plugin's own module, by its package name: the host loads this file by path, so a relative
    # import has no parent package here (a deep plugin: the engine's modules load with it)
    from importlib import import_module

    api = import_module(f"{__name__}.api")
    host.state.setdefault("live_weights_gate", host.lock)
    watch = (os.environ.get(WATCH_ENV) or "").strip() == "1"
    return _Watched(host, api) if watch else _LiveWeights(host, api)


class _LiveWeights:
    """Routes and health. No request-path hook: the engine serves every request as it would headless."""

    def __init__(self, host, api):
        self.host, self.api = host, api
        self.state = host.state
        self.routes = [{"method": "*", "prefix": PREFIX, "handler": self._route}]
        self.models = []
        self.knobs = list(KNOBS)

    def _route(self, request):
        refusal = request.allowed(WRITE_RULE)
        if refusal is not None:
            return refusal
        rest = [p for p in (request.path or "").split("/") if p][3:]
        raw = request.path + ("?" + request.query if request.query else "")
        body = request.body if isinstance(request.body, dict) else {}
        try:
            status, out = self.api.handle(self.state, request.method, rest, raw, body)
        except self.host.Refusal as exc:
            return exc.status, _JSON, {"error": {"type": exc.type, "message": exc.message}}
        return status, _JSON, out

    def health(self):
        sess = self.state.get("live_weights")
        return {
            "session": sess is not None,
            "tensors": len(getattr(sess, "entries", {}) or {}),
            "modified": len(getattr(sess, "_backups", {}) or {}),
            "backup_bytes": int(getattr(sess, "_backup_bytes", 0) or 0),
            "self_rewrite": self.state.get("self_rewrite") is not None,
            "watch_chat": False,
        }

    def stop(self):
        # a later enable starts from the engine's own weights again
        self.state.pop("live_weights", None)
        self.state.pop("self_rewrite", None)


class _Watched(_LiveWeights):
    """The chat watch: owns `plan` and feeds the self-rewrite workload in `finish`."""

    def plan(self, request):
        if not isinstance(request, dict) or not request.get("chat"):
            return None
        body = request.get("body")
        msgs = body.get("messages") if isinstance(body, dict) else None
        if not isinstance(msgs, list):
            return None
        last_user = next((str(m.get("content") or "") for m in reversed(msgs)
                          if isinstance(m, dict) and m.get("role") == "user"), "")
        # the engine reads nothing of the plan but `routing`, which this one has not: the request
        # is served as it would be headless
        return {"live_weights": {"prompt": last_user}} if last_user.strip() else None

    def finish(self, plan, row):
        info = plan.get("live_weights") if isinstance(plan, dict) else None
        sr = self.state.get("self_rewrite")
        if not info or row is None or sr is None or getattr(row, "status", 200) >= 400:
            return
        # the answer's ids are on the row when the transcript writer is on; without it the turn is
        # still recorded, by its outcome (a length finish, the argument-loop guard)
        tok = self.state.get("tok")
        out = getattr(row, "out", None)
        ids = out[0] if isinstance(out, (list, tuple)) and out else None
        text = ""
        if ids and hasattr(tok, "decode"):
            try:
                text = tok.decode(ids, skip_special_tokens=True)
            except Exception:                              # noqa: BLE001
                text = ""
        try:
            sr.workload.record_chat(
                prompt=info["prompt"],
                response=text,
                finish_reason=getattr(row, "finish_reason", None) or "stop",
                tokens=int(getattr(row, "completion_tokens", 0) or 0),
                argloop=bool(getattr(row, "argloop", None)),
            )
        except Exception:                                  # noqa: BLE001
            pass

    def health(self):
        out = super().health()
        out["watch_chat"] = True
        return out
