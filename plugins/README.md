# Official plugins

Production TandemApp plugins live here as one self-contained folder per plugin:

```text
plugins/
  <plugin-name>/
    plugin.json
    main.py
    README.md
    tandemapp_plugin/
      __init__.py
    plugin.sig.json   # optional Ed25519 signature over the folder tree
```

Create a new plugin from a blueprint in `templates/`:

```bash
python3 tools/new_plugin.py <plugin-name> --template tool-blueprint
```

Run `python3 tools/build_catalog.py` and `python3 tools/check_all.py` after adding or updating a plugin.
