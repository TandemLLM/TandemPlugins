"""panel-blueprint: TandemApp sandboxed panel + read-only tool blueprint."""

from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tandemapp_plugin import Plugin  # noqa: E402

plugin = Plugin()


@plugin.tool(
    "ping_status",
    description="Return a read-only snapshot of plugin state for the panel.",
    input_schema={
        "type": "object",
        "properties": {
            "label": {
                "type": "string",
                "maxLength": 64,
            }
        },
        "additionalProperties": False,
    },
    read_only=True,
    destructive=False,
    idempotent=True,
    open_world=False,
)
def ping_status(args, ctx):
    return {
        "plugin": plugin.name,
        "version": plugin.version,
        "headline": plugin.settings.get("headline", "Plugin panel ready"),
        "label": args.get("label") or "default",
        "capabilities": sorted(plugin.capabilities),
    }


if __name__ == "__main__":
    plugin.main()
