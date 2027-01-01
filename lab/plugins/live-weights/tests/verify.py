#!/usr/bin/env python3
"""Prove the plugin on a running engine, through the Lab host.

    python3 tests/verify.py [--engine http://127.0.0.1:8120] [--token BEARER] [--keep-enabled]

The plugin must be installed in the Lab directory the engine reads. The script enables it when it
is not (and disables it again afterwards unless --keep-enabled), edits one EXL3 tensor, checks the
diff, restores the tensor and checks that the restore is exact. Standard library only.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

PLUGIN = "live-weights"
PREFIX = f"/v1/lab/{PLUGIN}"


class Client:
    def __init__(self, base, token):
        self.base, self.token = base.rstrip("/"), token

    def call(self, method, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.status, json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read() or b"{}")


def fingerprint(c, name):
    """A small, exact read of one tensor: its first rows and its histogram."""
    q = urllib.parse.urlencode({"name": name, "col_limit": 8, "preview_h": 2, "preview_w": 2, "bins": 4})
    status, body = c.call("GET", f"{PREFIX}/tensor?{q}")
    if status != 200:
        raise SystemExit(f"tensor read failed: {status} {body}")
    return json.dumps({"row_slice": body.get("row_slice"), "histogram": body.get("histogram")}, sort_keys=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", default=os.environ.get("TANDEM_LAB_ENGINE_URL", "http://127.0.0.1:8120"))
    ap.add_argument("--token", default=os.environ.get("TANDEM_LAB_TOKEN", ""))
    ap.add_argument("--keep-enabled", action="store_true")
    a = ap.parse_args()
    c = Client(a.engine, a.token)

    status, lab = c.call("GET", "/v1/lab/status")
    if status != 200:
        raise SystemExit(f"the Lab host is not answering on {a.engine}: {status} {lab}")
    entry = next((p for p in lab.get("plugins") or [] if p.get("id") == PLUGIN), None)
    if entry is None:
        raise SystemExit(f"{PLUGIN} is not installed in the Lab directory this engine reads")
    was_enabled = bool(entry.get("enabled"))
    if not was_enabled:
        status, out = c.call("POST", f"/v1/lab/plugins/{PLUGIN}/enable")
        if status != 200 or not out.get("loaded"):
            raise SystemExit(f"enable failed: {status} {out}")
    try:
        status, st = c.call("GET", f"{PREFIX}/status")
        if status != 200 or not st.get("exl3_tensors"):
            raise SystemExit(f"no editable EXL3 tensors on this engine: {status} {st}")
        status, listed = c.call("GET", f"{PREFIX}/tensors?format=exl3&layer=0&limit=1")
        if status != 200 or not listed.get("tensors"):
            status, listed = c.call("GET", f"{PREFIX}/tensors?format=exl3&limit=1")
        name = listed["tensors"][0]["name"]
        before = fingerprint(c, name)
        status, edited = c.call("POST", f"{PREFIX}/edit",
                                {"name": name, "op": "multiply", "scope": "tensor", "value": 2.0})
        if status != 200 or edited.get("modified_tensors") != 1:
            raise SystemExit(f"edit failed: {status} {edited}")
        status, diff = c.call("GET", f"{PREFIX}/diff")
        if status != 200 or diff.get("modified_count") != 1:
            raise SystemExit(f"diff after the edit: {status} {diff}")
        if fingerprint(c, name) == before:
            raise SystemExit("the edit did not change the tensor")
        status, restored = c.call("POST", f"{PREFIX}/restore", {"tensor": name})
        if status != 200:
            raise SystemExit(f"restore failed: {status} {restored}")
        status, diff = c.call("GET", f"{PREFIX}/diff")
        if status != 200 or diff.get("modified_count") != 0:
            raise SystemExit(f"diff after the restore: {status} {diff}")
        if fingerprint(c, name) != before:
            raise SystemExit("the restore is not exact")
        status, lab = c.call("GET", "/v1/lab/status")
        health = next((p.get("health") or {} for p in lab.get("plugins") or [] if p.get("id") == PLUGIN), {})
        print(f"ok: {PLUGIN} v{entry.get('version')} on {a.engine}: edited and restored {name} "
              f"({st['exl3_tensors']} editable tensors); health {json.dumps(health, sort_keys=True)}")
    finally:
        if not was_enabled and not a.keep_enabled:
            c.call("POST", f"/v1/lab/plugins/{PLUGIN}/disable")
    return 0


if __name__ == "__main__":
    sys.exit(main())
