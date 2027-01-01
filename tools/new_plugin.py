#!/usr/bin/env python3
"""Scaffold a new TandemApp plugin under plugins/<name> from a blueprint in templates/."""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATES_DIR = os.path.join(ROOT, "templates")
SDK_FILE = os.path.join(ROOT, "sdk", "tandemapp_plugin", "__init__.py")
NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,47}$")


def available_templates() -> list[str]:
    if not os.path.isdir(TEMPLATES_DIR):
        return []
    return sorted(
        d for d in os.listdir(TEMPLATES_DIR)
        if os.path.isfile(os.path.join(TEMPLATES_DIR, d, "plugin.json"))
    )


def _title_from_name(name: str) -> str:
    return " ".join(part.capitalize() for part in name.split("-"))


def scaffold(name: str, template: str, out_dir: str, title: str | None = None) -> str:
    if not NAME_RE.match(name):
        raise ValueError("name must be lowercase letters, digits, and dashes (max 48 chars)")
    src = os.path.join(TEMPLATES_DIR, template)
    if not os.path.isfile(os.path.join(src, "plugin.json")):
        choices = ", ".join(available_templates()) or "none"
        raise ValueError(f"unknown template {template!r} (available: {choices})")
    dst = os.path.join(out_dir, name)
    if os.path.exists(dst):
        raise FileExistsError(f"target folder already exists: {dst}")

    os.makedirs(out_dir, exist_ok=True)
    shutil.copytree(
        src,
        dst,
        ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store", "plugin.sig.json"),
    )

    manifest_path = os.path.join(dst, "plugin.json")
    with open(manifest_path, encoding="utf-8") as fh:
        manifest = json.load(fh)
    manifest["name"] = name
    manifest["version"] = "0.1.0"
    manifest["title"] = title or _title_from_name(name)
    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=1)
        fh.write("\n")

    vendored_dir = os.path.join(dst, "tandemapp_plugin")
    os.makedirs(vendored_dir, exist_ok=True)
    shutil.copyfile(SDK_FILE, os.path.join(vendored_dir, "__init__.py"))

    readme_path = os.path.join(dst, "README.md")
    with open(readme_path, "w", encoding="utf-8") as fh:
        fh.write(
            f"# {name}\n\n"
            f"{manifest.get('description', 'TandemApp plugin.')}\n\n"
            f"Scaffolded from `templates/{template}`. Edit `plugin.json` and `main.py`, "
            f"then run `python3 tools/check_all.py` and `python3 tools/build_catalog.py`.\n"
        )
    return dst


def main(argv: list[str] | None = None) -> int:
    templates = available_templates()
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("name", help="plugin id (lowercase letters, digits, dashes; max 48 chars)")
    ap.add_argument(
        "--template",
        default="tool-blueprint",
        choices=templates or None,
        help="blueprint folder under templates/ (default: tool-blueprint)",
    )
    ap.add_argument(
        "--out-dir",
        default=os.path.join(ROOT, "plugins"),
        help="parent directory for the new plugin (default: plugins/)",
    )
    ap.add_argument("--title", help="human-readable title for plugin.json")
    args = ap.parse_args(argv)
    try:
        dst = scaffold(args.name, args.template, os.path.abspath(args.out_dir), args.title)
    except (ValueError, FileExistsError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    print(f"created {dst} from templates/{args.template}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
