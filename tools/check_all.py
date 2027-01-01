#!/usr/bin/env python3
"""Validate every plugin under plugins/ and every blueprint under templates/.

Checks each folder for:
  - forbidden symlinks or non-regular files
  - valid plugin.json matching its folder name and plugin-v1 / hooks-v1 versions
  - MCP tool annotations and strict additionalProperties: false via tandemapp_plugin
  - byte-identical vendored sdk/tandemapp_plugin/__init__.py
  - zero drift between plugin.json and registered Python handlers (Plugin.check())
  - optional full TandemApp controller check via --tandemapp-dir (tools/plugin_check.py)
"""

from __future__ import annotations

import argparse
import json
import os
import stat
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SDK_DIR = os.path.join(ROOT, "sdk")
SDK_FILE = os.path.join(SDK_DIR, "tandemapp_plugin", "__init__.py")
IGNORE_DIRS = {".git", "__pycache__"}
IGNORE_FILES = {".DS_Store"}

if SDK_DIR not in sys.path:
    sys.path.insert(0, SDK_DIR)

from tandemapp_plugin import HOOKS_API, PLUGIN_API, validate_tool  # noqa: E402


def discover_plugin_dirs(root: str) -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    for section in ("plugins", "templates"):
        base = os.path.join(root, section)
        if not os.path.isdir(base):
            continue
        for entry in sorted(os.listdir(base)):
            folder = os.path.join(base, entry)
            if os.path.isdir(folder) and os.path.isfile(os.path.join(folder, "plugin.json")):
                found.append((section, folder))
    return found


def _check_tree(folder: str) -> list[str]:
    errors: list[str] = []
    for dirpath, dirnames, filenames in os.walk(folder, followlinks=False):
        dirnames[:] = sorted(d for d in dirnames if d not in IGNORE_DIRS)
        for d in list(dirnames):
            full = os.path.join(dirpath, d)
            if os.path.islink(full):
                errors.append(f"{os.path.relpath(full, folder)}: symlinks are forbidden")
        for fn in sorted(filenames):
            if fn in IGNORE_FILES or fn.endswith(".pyc") or fn.startswith("._"):
                continue
            full = os.path.join(dirpath, fn)
            st = os.lstat(full)
            if stat.S_ISLNK(st.st_mode):
                errors.append(f"{os.path.relpath(full, folder)}: symlinks are forbidden")
            elif not stat.S_ISREG(st.st_mode):
                errors.append(f"{os.path.relpath(full, folder)}: only regular files are allowed")
    return errors


def _check_handler_parity(folder: str, manifest: dict) -> list[str]:
    entry = manifest.get("entry") or {}
    cmd = entry.get("command") or []
    if len(cmd) < 2 or not cmd[0].startswith("python"):
        return []
    script = os.path.join(folder, cmd[1])
    if not os.path.isfile(script):
        return [f"entry script missing: {cmd[1]}"]
    probe = (
        "import importlib.util, json, sys\n"
        "spec = importlib.util.spec_from_file_location('_plugin_mod', sys.argv[1])\n"
        "mod = importlib.util.module_from_spec(spec)\n"
        "spec.loader.exec_module(mod)\n"
        "p = getattr(mod, 'plugin', None)\n"
        "if p is None:\n"
        "    print(json.dumps(['module does not expose top-level plugin instance']))\n"
        "    sys.exit(0)\n"
        "print(json.dumps(p.check()))\n"
    )
    with tempfile.TemporaryDirectory(prefix="tandem-check-") as tmp:
        env = os.environ.copy()
        env["TANDEM_PLUGIN"] = str(manifest.get("name", ""))
        env["TANDEM_PLUGIN_VERSION"] = str(manifest.get("version", ""))
        env["TANDEM_PLUGIN_SETTINGS"] = "{}"
        env["TANDEM_PLUGIN_CAPABILITIES"] = "[]"
        env["TANDEM_PLUGIN_DATA"] = tmp
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        proc = subprocess.run(
            [sys.executable, "-c", probe, script],
            cwd=folder,
            env=env,
            capture_output=True,
            text=True,
            timeout=15,
        )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip().splitlines()
        last = detail[-1] if detail else f"exit {proc.returncode}"
        return [f"import/check failed: {last}"]
    try:
        diffs = json.loads(proc.stdout.strip() or "[]")
    except ValueError as exc:
        return [f"invalid parity check output: {exc}"]
    return [f"manifest/code mismatch: {d}" for d in diffs]


def _check_with_tandemapp(folder: str, tandemapp_dir: str) -> list[str]:
    checker = os.path.join(tandemapp_dir, "tools", "plugin_check.py")
    if not os.path.isfile(checker):
        return [f"TandemApp checker not found at {checker}"]
    proc = subprocess.run(
        [sys.executable, checker, folder],
        capture_output=True,
        text=True,
        timeout=30,
    )
    if proc.returncode == 0:
        return []
    lines = [ln for ln in (proc.stdout + "\n" + proc.stderr).splitlines() if ln.strip()]
    return [f"plugin_check.py: {ln}" for ln in lines] or [f"plugin_check.py exited {proc.returncode}"]


def check_folder(folder: str, tandemapp_dir: str | None = None) -> list[str]:
    errors = _check_tree(folder)
    manifest_path = os.path.join(folder, "plugin.json")
    try:
        with open(manifest_path, encoding="utf-8") as fh:
            manifest = json.load(fh)
    except (OSError, ValueError) as exc:
        return errors + [f"plugin.json: {exc}"]

    folder_name = os.path.basename(folder)
    if manifest.get("name") != folder_name:
        errors.append(f"name {manifest.get('name')!r} does not match folder {folder_name!r}")
    if manifest.get("plugin_api") != PLUGIN_API:
        errors.append(f"plugin_api {manifest.get('plugin_api')!r} != {PLUGIN_API!r}")
    if manifest.get("kind", "plugin") == "plugin" and manifest.get("hooks_api") != HOOKS_API:
        errors.append(f"hooks_api {manifest.get('hooks_api')!r} != {HOOKS_API!r}")

    contributes = manifest.get("contributes") or {}
    for tool in contributes.get("tools") or []:
        errors.extend(validate_tool(tool))

    for panel in contributes.get("panels") or []:
        rel = panel.get("path", "")
        full = os.path.normpath(os.path.join(folder, rel))
        if not rel or not full.startswith(os.path.normpath(folder) + os.sep) or not os.path.isfile(full):
            errors.append(f"panel {panel.get('name')!r}: missing file {rel!r}")

    vendored = os.path.join(folder, "tandemapp_plugin", "__init__.py")
    if not os.path.isfile(vendored):
        errors.append("missing vendored tandemapp_plugin/__init__.py")
    elif open(vendored, "rb").read() != open(SDK_FILE, "rb").read():
        errors.append("vendored tandemapp_plugin/__init__.py differs from sdk/tandemapp_plugin/__init__.py")

    if not errors:
        errors.extend(_check_handler_parity(folder, manifest))

    if tandemapp_dir:
        errors.extend(_check_with_tandemapp(folder, tandemapp_dir))
    return errors


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("folders", nargs="*", help="optional plugin folders to check (default: all)")
    ap.add_argument(
        "--tandemapp-dir",
        default=os.environ.get("TANDEMAPP_DIR"),
        help="path to a TandemApp checkout to run tools/plugin_check.py",
    )
    args = ap.parse_args(argv)

    targets: list[str]
    if args.folders:
        targets = [os.path.abspath(f) for f in args.folders]
    else:
        targets = [folder for _, folder in discover_plugin_dirs(ROOT)]

    if not targets:
        print("no plugins or blueprints found", file=sys.stderr)
        return 1

    failed = 0
    for folder in targets:
        rel = os.path.relpath(folder, ROOT)
        errs = check_folder(folder, tandemapp_dir=args.tandemapp_dir)
        if errs:
            failed += 1
            print(f"FAIL {rel}")
            for err in errs:
                print(f"  - {err}")
        else:
            print(f"OK   {rel}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
