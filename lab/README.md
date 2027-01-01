# TandemLLM Lab registry

The plugins the TandemLLM Lab installs: engine experiments that TandemApp's Lab page lists,
installs, enables, disables, updates and removes on a running TandemEngine.

This is not the `plugins/` folder of this repository. That one holds TandemApp's **plugin-v1**
plugins (a `plugin.json` and an MCP server, catalogued in `catalog.json`). A Lab plugin is another
kind: a folder with `lab.toml`, an engine part (`engine/ext.py` or `engine/<id>.patch`), an
optional panel (`app/panel.js`), skills and tests. Lab plugins live here, under `lab/plugins/`,
and the plugin-v1 tooling does not read this folder.

## Layout

```
lab/
  index.json            the registry index the Lab fetches
  plugins/<id>/         one plugin per folder
```

An index entry names the plugin and where to clone it:

```json
{
  "id": "live-weights",
  "name": "Live Weights",
  "version": "0.1.0",
  "kind": "mixed",
  "reload": "hot",
  "summary": "…",
  "authors": ["…"],
  "license": "MIT",
  "homepage": "https://github.com/TandemLLM/TandemPlugins",
  "paper": { "title": "…", "url": "https://arxiv.org/abs/…", "authors": "…", "license": "…" },
  "reviewed": false,
  "url": "https://github.com/TandemLLM/TandemPlugins",
  "subdir": "lab/plugins/live-weights"
}
```

`reviewed: true` means a second reviewer has run the acceptance checks on that version. `url` and
`subdir` are what the Lab's Install button clones.

## Installing

In TandemApp open the Lab page, Registry tab, and install from the list; or use Install from GitHub
with the repository URL and the subdirectory `lab/plugins/<id>`. The Lab clones the plugin into
`~/.tandem/lab/plugins/<id>/`, validates it and installs it disabled; nothing of a plugin runs
until you enable it.

## Adding one

The protocol (what a plugin may contain, the manifest, the reload classes, the proof a plugin
needs) is `docs/lab/PROTOCOL.md` in TandemApp, and the app/engine interface is
`docs/lab/INTERFACE.md` there. A pull request adds the plugin folder and its index entry.
