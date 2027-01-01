# TandemPlugins

Official plugins and starter blueprints for [TandemApp](https://github.com/TandemLLM/TandemApp), built for `plugin-v1` (`1.0`) and `hooks-v1` (`1.0`).

Each plugin lives in its own folder with a `plugin.json` manifest, a Python entry point speaking MCP over stdio, and a local copy of `tandemapp_plugin`. TandemApp installs any plugin from a full 40-char git commit with `subdir`, from a local folder, or from a `.whl` file.

## Repository layout

- `plugins/`: official TandemApp plugins, one folder per plugin.
- `templates/`: four runnable blueprints (`tool-blueprint`, `hook-blueprint`, `provider-blueprint`, `panel-blueprint`).
- `sdk/tandemapp_plugin/`: pinned copy of TandemApp's Python plugin SDK (`0.1.0`) copied into each plugin folder.
- `tools/`: zero-dependency scripts to scaffold (`new_plugin.py`), check (`check_all.py`), build wheels (`build_wheel.py`), and update `catalog.json` (`build_catalog.py`).
- `tests/`: unit tests that run every blueprint over JSON-RPC 2.0 stdio.
- `catalog.json`: generated index with each plugin's `plugin-tree-v1` SHA-256 digest.

## Install a plugin in TandemApp

Open **Settings -> Plugins -> Install** in TandemApp and choose **Git**, or call the controller API with a full 40-char commit hash and `subdir`:

```bash
curl -X POST http://127.0.0.1:8080/v1/fleet/plugins \
  -H 'Content-Type: application/json' \
  -d '{
    "source": {
      "type": "git",
      "url": "https://github.com/TandemLLM/TandemPlugins.git",
      "commit": "<40-char-commit-sha>",
      "subdir": "plugins/<plugin-name>"
    }
  }'
```

TandemApp refuses branch names, tags, and short commit IDs because they can move. Run `git rev-parse HEAD` to get the full hash.

## Start a plugin from a blueprint

Run `tools/new_plugin.py` to create a new folder under `plugins/` from any blueprint in `templates/`:

```bash
python3 tools/new_plugin.py my-plugin --template tool-blueprint
```

Available blueprints:

| blueprint | contributes | default trust | capabilities |
|-|-|-|-|
| `tool-blueprint` | MCP tool (`echo`) and settings form | `sandboxed` | none |
| `hook-blueprint` | `request.finished` observer hook | `sandboxed` | `prompts:meta` |
| `provider-blueprint` | conductor `classify` decision provider | `sandboxed` | `prompts:redacted`, `settings:read` |
| `panel-blueprint` | sandboxed UI panel and read-only status tool | `sandboxed` | `settings:read` |

## Testing and packaging

Run the local checks and stdio tests with Python 3.11 or newer:

```bash
python3 tools/check_all.py
python3 tools/build_catalog.py --check
python3 -m unittest discover -s tests -v
```

Pass `--tandemapp-dir` to run TandemApp's own `tools/plugin_check.py` against every plugin and blueprint:

```bash
python3 tools/check_all.py --tandemapp-dir ../TandemApp
```

Build a wheel for upload (`POST /v1/fleet/plugins/upload`) or release assets:

```bash
python3 tools/build_wheel.py plugins/<plugin-name> --out dist/
```

## Security and signing

Every plugin defaults to `trust: sandboxed` with zero capabilities granted at install. A sandboxed process sees only its own folder (read-only), its `TANDEM_PLUGIN_DATA` folder, and any `network:<host>` host explicitly granted by the admin.

Sign a plugin folder with `tools/plugin_sign.py` from `TandemApp` right before publishing:

```bash
python3 ../TandemApp/tools/plugin_sign.py sign --key /path/to/publisher.pem plugins/<plugin-name>
```

Sign last. Any edit after signing changes the `plugin-tree-v1` SHA-256 digest and breaks `plugin.sig.json`. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
