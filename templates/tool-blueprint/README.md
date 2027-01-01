# tool-blueprint

Minimal `plugin-v1` blueprint exposing one read-only MCP tool (`echo`) and one string setting (`prefix`).

Use it as a starting point for Chat tools:

```bash
python3 tools/new_plugin.py my-tool --template tool-blueprint
```

Capabilities requested: none (`trust: sandboxed`).
