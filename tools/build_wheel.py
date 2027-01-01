#!/usr/bin/env python3
"""Package a plugin folder into a TandemApp-compatible .whl archive with RECORD hashes."""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import re
import stat
import sys
import zipfile

IGNORE_DIRS = {".git", "__pycache__"}
IGNORE_FILES = {".DS_Store"}


def _dist_name(plugin_name: str) -> str:
    return re.sub(r"[-_.]+", "_", plugin_name).lower()


def _record_hash(data: bytes) -> str:
    digest = hashlib.sha256(data).digest()
    return "sha256=" + base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def build_wheel(folder: str, out_dir: str) -> str:
    folder = os.path.abspath(folder)
    manifest_path = os.path.join(folder, "plugin.json")
    with open(manifest_path, encoding="utf-8") as fh:
        manifest = json.load(fh)

    name = manifest["name"]
    version = manifest["version"]
    dist = _dist_name(name)
    dist_info = f"{dist}-{version}.dist-info"
    os.makedirs(out_dir, exist_ok=True)
    wheel_path = os.path.join(out_dir, f"{dist}-{version}-py3-none-any.whl")

    files: list[tuple[str, str, int]] = []
    for dirpath, dirnames, filenames in os.walk(folder, followlinks=False):
        dirnames[:] = sorted(d for d in dirnames if d not in IGNORE_DIRS)
        for fn in sorted(filenames):
            if fn in IGNORE_FILES or fn.endswith(".pyc") or fn.startswith("._"):
                continue
            full = os.path.join(dirpath, fn)
            st = os.lstat(full)
            if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
                raise ValueError(f"{full}: only regular files may be packaged in a wheel")
            rel = os.path.relpath(full, folder).replace(os.sep, "/")
            mode = 0o100755 if (st.st_mode & 0o100) else 0o100644
            files.append((f"{name}/{rel}", full, mode))
    files.sort(key=lambda item: item[0].encode("utf-8"))

    metadata = (
        f"Metadata-Version: 2.1\n"
        f"Name: {name}\n"
        f"Version: {version}\n"
        f"Summary: {manifest.get('description', 'TandemApp plugin')}\n"
        f"License: {manifest.get('license', 'MIT')}\n"
    ).encode("utf-8")
    wheel_meta = (
        "Wheel-Version: 1.0\n"
        "Generator: tandem-plugins-build-wheel\n"
        "Root-Is-Purelib: true\n"
        "Tag: py3-none-any\n"
    ).encode("utf-8")

    record_lines: list[str] = []
    with zipfile.ZipFile(wheel_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for arcname, full, mode in files:
            data = open(full, "rb").read()
            zi = zipfile.ZipInfo(arcname, date_time=(2027, 1, 1, 0, 0, 0))
            zi.external_attr = mode << 16
            zf.writestr(zi, data)
            record_lines.append(f"{arcname},{_record_hash(data)},{len(data)}")

        for meta_name, payload in (
            (f"{dist_info}/METADATA", metadata),
            (f"{dist_info}/WHEEL", wheel_meta),
        ):
            zi = zipfile.ZipInfo(meta_name, date_time=(2027, 1, 1, 0, 0, 0))
            zi.external_attr = 0o100644 << 16
            zf.writestr(zi, payload)
            record_lines.append(f"{meta_name},{_record_hash(payload)},{len(payload)}")

        record_name = f"{dist_info}/RECORD"
        record_lines.append(f"{record_name},,")
        record_bytes = ("\n".join(record_lines) + "\n").encode("utf-8")
        zi = zipfile.ZipInfo(record_name, date_time=(2027, 1, 1, 0, 0, 0))
        zi.external_attr = 0o100644 << 16
        zf.writestr(zi, record_bytes)

    return wheel_path


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", help="plugin folder containing plugin.json")
    ap.add_argument("--out", default="dist", help="output directory for the .whl file")
    args = ap.parse_args(argv)
    try:
        out = build_wheel(args.folder, os.path.abspath(args.out))
    except (OSError, ValueError, KeyError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    print(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
