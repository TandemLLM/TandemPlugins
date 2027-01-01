#!/usr/bin/env python3
"""Generate or verify catalog.json from plugins/*/plugin.json and templates/*/plugin.json."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import stat
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SDK_DIR = os.path.join(ROOT, "sdk")
CATALOG_PATH = os.path.join(ROOT, "catalog.json")
REPO_URL = "https://github.com/TandemLLM/TandemPlugins"
IGNORE_DIRS = {".git", "__pycache__"}
IGNORE_FILES = {".DS_Store"}

if SDK_DIR not in sys.path:
    sys.path.insert(0, SDK_DIR)

from tandemapp_plugin import PLUGIN_API, SDK_VERSION  # noqa: E402


def file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def tree_digest(folder: str) -> str:
    """Compute TandemApp's exact plugin-tree-v1 SHA-256 digest."""
    rows: list[tuple[str, str, bool]] = []
    for dirpath, dirnames, filenames in os.walk(folder, followlinks=False):
        dirnames[:] = sorted(d for d in dirnames if d not in IGNORE_DIRS)
        for fn in sorted(filenames):
            if fn in IGNORE_FILES or fn.endswith(".pyc") or fn.startswith("._"):
                continue
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, folder).replace(os.sep, "/")
            if rel == "plugin.sig.json":
                continue
            st = os.lstat(full)
            if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
                raise ValueError(f"{rel}: not a regular file")
            rows.append((rel, full, bool(st.st_mode & 0o100)))
    rows.sort(key=lambda item: item[0].encode("utf-8"))
    h = hashlib.sha256(b"plugin-tree-v1\n")
    for rel, full, executable in rows:
        h.update(f"{file_sha256(full)} {'x' if executable else '-'} {rel}\n".encode("utf-8"))
    return h.hexdigest()


def _entry_for(section: str, folder: str) -> dict:
    with open(os.path.join(folder, "plugin.json"), encoding="utf-8") as fh:
        m = json.load(fh)
    contributes = m.get("contributes") or {}
    summary: dict[str, list[str]] = {}
    for key in sorted(contributes):
        items = contributes[key]
        if isinstance(items, list) and items:
            if isinstance(items[0], dict):
                summary[key] = [str(it.get("name", "")) for it in items]
            else:
                summary[key] = [str(it) for it in items]
    return {
        "name": m["name"],
        "version": m["version"],
        "title": m.get("title") or m["name"],
        "description": m.get("description") or "",
        "license": m.get("license") or "MIT",
        "tandemapp": m.get("tandemapp") or ">=0.15",
        "subdir": f"{section}/{os.path.basename(folder)}",
        "trust": m.get("trust") or "sandboxed",
        "capabilities": list(m.get("capabilities") or []),
        "contributes": summary,
        "signed": os.path.isfile(os.path.join(folder, "plugin.sig.json")),
        "tree_sha256": tree_digest(folder),
    }


def build_catalog(root: str = ROOT) -> dict:
    out: dict[str, object] = {
        "catalog_version": "1.0",
        "repo": REPO_URL,
        "plugin_api": PLUGIN_API,
        "sdk_version": SDK_VERSION,
        "plugins": [],
        "templates": [],
    }
    for section in ("plugins", "templates"):
        base = os.path.join(root, section)
        if not os.path.isdir(base):
            continue
        entries = []
        for entry in sorted(os.listdir(base)):
            folder = os.path.join(base, entry)
            if os.path.isdir(folder) and os.path.isfile(os.path.join(folder, "plugin.json")):
                entries.append(_entry_for(section, folder))
        out[section] = entries
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--check", action="store_true", help="exit 1 if catalog.json is out of date")
    args = ap.parse_args(argv)

    rendered = json.dumps(build_catalog(ROOT), indent=2) + "\n"
    if args.check:
        if not os.path.isfile(CATALOG_PATH):
            print("catalog.json is missing; run python3 tools/build_catalog.py", file=sys.stderr)
            return 1
        current = open(CATALOG_PATH, encoding="utf-8").read()
        if current != rendered:
            print("catalog.json is out of date; run python3 tools/build_catalog.py", file=sys.stderr)
            return 1
        print("catalog.json is up to date")
        return 0

    with open(CATALOG_PATH, "w", encoding="utf-8") as fh:
        fh.write(rendered)
    print(f"wrote {CATALOG_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
