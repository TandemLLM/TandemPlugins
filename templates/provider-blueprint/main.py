"""provider-blueprint: TandemApp decision provider blueprint (standard library only)."""

from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tandemapp_plugin import Plugin, Refused  # noqa: E402

plugin = Plugin()


def _current_rules() -> list[dict]:
    if plugin.granted("settings:read"):
        try:
            live = plugin.read_settings()
            if isinstance(live, dict) and isinstance(live.get("rules"), list):
                return live["rules"]
        except Refused:
            pass
    rules = plugin.settings.get("rules")
    return rules if isinstance(rules, list) else []


@plugin.decision("rules", question="classify")
def classify(ask, ctx):
    text = (ask.text or "").lower()
    options = list(ask.options or [])
    for rule in _current_rules():
        label = rule.get("label")
        if label not in options:
            continue
        words = rule.get("words") or []
        if any(isinstance(w, str) and w.lower() in text for w in words):
            return {"label": label, "confidence": 0.9}
    fallback = sorted(options)[0] if options else "chat"
    return {"label": fallback, "confidence": 0.0}


if __name__ == "__main__":
    plugin.main()
