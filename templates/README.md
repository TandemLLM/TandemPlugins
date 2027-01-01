# Plugin blueprints

Each folder under `templates/` is a complete, runnable `plugin-v1` plugin you can install as-is for testing or copy into `plugins/` with `tools/new_plugin.py`.

| folder | archetype | what it demonstrates |
|-|-|-|
| `tool-blueprint` | MCP tool | strict JSON Schema input, all four MCP annotations, `ToolError`, typed settings form |
| `hook-blueprint` | `hooks-v1` observer | `request.finished` observer hook with `prompts:meta`, writing JSONL to `TANDEM_PLUGIN_DATA` |
| `provider-blueprint` | decision provider | conductor `classify` provider with `prompts:redacted` and live `settings:read` |
| `panel-blueprint` | sandboxed UI panel | CSP-sandboxed HTML panel talking to TandemApp over `postMessage` (`tandem-bridge`) plus a read-only tool |

Scaffold a new plugin into `plugins/` from any blueprint:

```bash
python3 tools/new_plugin.py my-plugin --template tool-blueprint
```

All four blueprints run in CI through `tools/check_all.py` and `tests/test_blueprints.py`.
