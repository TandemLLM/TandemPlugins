"""What the tests reach the plugin through. The engine's own mount (`server/engine_routes.py`) is not
part of the plugin: here the Lab host's plugin object answers, with a request built from the
arguments, through the fake HTTP handler the tests pass.
"""
import types
from urllib.parse import urlsplit

from server.ext import Refusal

from tandem_lab_plugin_live_weights import api as live_weights_api
from tandem_lab_plugin_live_weights import ext

__all__ = ["engine_routes", "live_weights_api"]


def _request(handler, method, path, query, body):
    def allowed(rule):
        if handler._allowed(rule):
            return None
        return 401, {"WWW-Authenticate": 'Bearer realm="TandemLLM"'}, {
            "error": {"type": "unauthorized", "message": "a bearer token or the dashboard session is needed"}}

    return types.SimpleNamespace(method=method, path=path, query=query, body=body, allowed=allowed)


class _EngineRoutes:
    """`serve(handler, state, method, path, body)`: the plugin's route handler, answered through the
    handler's `_json` (the tests read `handler.result`). The query string comes from the handler's
    own path, as the engine's route reads it."""

    def serve(self, handler, state, method, path, body=None):
        sp = urlsplit(getattr(handler, "path", None) or path)
        obj = ext.start(types.SimpleNamespace(state=state, lock=state.get("live_weights_gate"), Refusal=Refusal))
        status, headers, out = obj._route(_request(handler, method, sp.path, sp.query, body))
        extra = (("Cache-Control", headers["Cache-Control"]),) if "Cache-Control" in headers else None
        return handler._json(status, out, extra_headers=extra)


engine_routes = _EngineRoutes()
