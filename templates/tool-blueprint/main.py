"""tool-blueprint: minimal TandemApp MCP tool plugin (standard library only)."""

from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tandemapp_plugin import Plugin, ToolError  # noqa: E402

plugin = Plugin()


@plugin.tool(
    "echo",
    description="Return the input text with an optional configured prefix.",
    input_schema={
        "type": "object",
        "properties": {
            "text": {
                "type": "string",
                "minLength": 1,
                "maxLength": 2000,
            }
        },
        "required": ["text"],
        "additionalProperties": False,
    },
    read_only=True,
    destructive=False,
    idempotent=True,
    open_world=False,
)
def echo(args, ctx):
    text = args["text"].strip()
    if not text:
        raise ToolError("text must contain at least one non-space character")
    prefix = plugin.settings.get("prefix", "")
    return f"{prefix}{text}"


if __name__ == "__main__":
    plugin.main()
