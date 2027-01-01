# panel-blueprint

Minimal `plugin-v1` blueprint combining a sandboxed HTML panel (`panel/index.html`) with a read-only MCP tool (`ping_status`).

TandemApp serves panels with `Content-Security-Policy: sandbox allow-scripts allow-forms; ... connect-src 'none'`. The panel calls `plugin.info`, `tools.call`, and `settings.read` strictly through `window.parent.postMessage({type: "tandem-bridge", ...})`.

Scaffold from this blueprint:

```bash
python3 tools/new_plugin.py my-panel --template panel-blueprint
```

Capabilities requested: `settings:read` (`trust: sandboxed`).
