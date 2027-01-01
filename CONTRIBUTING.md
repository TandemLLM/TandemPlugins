# Contributing to TandemPlugins

Every plugin under `plugins/<name>/` must match TandemApp's `plugin-v1` contract (`1.0`) and pass CI.

## Rules for every plugin

1. Keep the plugin self-contained under `plugins/<name>/`. TandemApp stages only that folder for `source.subdir` installs, and symlinks anywhere in the tree cause a refusal.
2. Copy `sdk/tandemapp_plugin/__init__.py` into `plugins/<name>/tandemapp_plugin/__init__.py`. Do not import shared modules from outside the plugin directory.
3. Give every MCP tool all four boolean annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`). Set `"additionalProperties": false` on every object schema in `inputSchema`, nested schemas included.
4. Ask only for the capabilities the code uses. Keep `trust: sandboxed` as the default, and avoid `prompts:full` whenever `prompts:meta` or `prompts:redacted` is enough.
5. Keep stdout for JSON-RPC 2.0 lines only. Write log output to stderr via `plugin.log(...)`.
6. Use placeholder hosts (`hooks.example.com`, `api.example.com`) in defaults and examples. Never commit live keys or tokens.

## Adding a new plugin

Start from a blueprint in `templates/`:

```bash
python3 tools/new_plugin.py my-plugin --template tool-blueprint
```

Edit `plugin.json` and `main.py` inside `plugins/my-plugin/`, update its `README.md`, and add tests under `tests/`.

Run the catalog generator and checks before opening a pull request:

```bash
python3 tools/build_catalog.py
python3 tools/check_all.py
python3 -m unittest discover -s tests -v
```

If `TandemApp` sits next to this repo, run its checker as well:

```bash
python3 tools/check_all.py --tandemapp-dir ../TandemApp
```

## Versioning and SDK updates

Bump `version` in `plugin.json` whenever files inside an existing plugin change. TandemApp refuses an upgrade when the files differ under the same version number.

When `sdk/tandemapp_plugin/__init__.py` updates from `TandemApp`, sync every plugin's local copy and run `python3 tools/check_all.py`.
