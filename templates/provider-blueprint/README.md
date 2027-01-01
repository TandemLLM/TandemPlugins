# provider-blueprint

Minimal `plugin-v1` conductor decision provider blueprint answering `classify` questions from ordered keyword rules.

By default TandemApp registers contributed decision providers in `shadow` mode. Add a decision provider of kind `plugin` targeting `<plugin-id>/rules` to activate it in `on` or `ab` mode.

Scaffold from this blueprint:

```bash
python3 tools/new_plugin.py my-provider --template provider-blueprint
```

Capabilities requested: `prompts:redacted`, `settings:read` (`trust: sandboxed`).
