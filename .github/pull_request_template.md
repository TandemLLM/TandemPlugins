## Summary

Describe the plugin or blueprint change and which TandemApp capabilities it uses.

## Checklist

- [ ] Plugin folder is self-contained under `plugins/<name>/` (no symlinks, vendored `tandemapp_plugin/__init__.py`)
- [ ] Every MCP tool sets all four boolean annotations and `"additionalProperties": false`
- [ ] `python3 tools/build_catalog.py` updated `catalog.json`
- [ ] `python3 tools/check_all.py` passes (and `--tandemapp-dir ../TandemApp` if available)
- [ ] `python3 -m unittest discover -s tests -v` passes
