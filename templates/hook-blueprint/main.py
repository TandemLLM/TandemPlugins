"""hook-blueprint: TandemApp observer hook blueprint (standard library only)."""

from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tandemapp_plugin import Plugin  # noqa: E402

plugin = Plugin()


@plugin.hook("finished")
def finished(call, ctx):
    name = os.path.basename(plugin.settings.get("filename", "finished.jsonl"))
    target = os.path.join(plugin.data_dir, name)
    os.makedirs(plugin.data_dir, exist_ok=True)
    row = {
        "id": call.event.get("id"),
        "model": call.event.get("model"),
        "tokens": call.event.get("tokens"),
        "ms": call.event.get("ms"),
    }
    with open(target, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(row, sort_keys=True) + "\n")
    return {"action": "continue"}


if __name__ == "__main__":
    plugin.main()
