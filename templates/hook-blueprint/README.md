# hook-blueprint

Minimal `plugin-v1` observer hook blueprint subscribing to `request.finished` with `prompts:meta` payload visibility.

Each completed request writes one JSON line (`id`, `model`, `tokens`, `ms`) inside `TANDEM_PLUGIN_DATA`.

Scaffold from this blueprint:

```bash
python3 tools/new_plugin.py my-hook --template hook-blueprint
```

Capabilities requested: `prompts:meta` (`trust: sandboxed`).
