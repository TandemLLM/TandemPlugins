"""End-to-end stdio JSON-RPC and tooling tests for TandemPlugins blueprints."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATES = os.path.join(ROOT, "templates")


class _StdioPlugin:
    def __init__(self, folder: str, settings: dict | None = None, capabilities: list[str] | None = None):
        self.folder = folder
        self.tmp = tempfile.TemporaryDirectory(prefix="tandem-plugin-test-")
        with open(os.path.join(folder, "plugin.json"), encoding="utf-8") as fh:
            manifest = json.load(fh)
        env = os.environ.copy()
        env["TANDEM_PLUGIN"] = manifest["name"]
        env["TANDEM_PLUGIN_VERSION"] = manifest["version"]
        env["TANDEM_PLUGIN_SETTINGS"] = json.dumps(settings or {})
        env["TANDEM_PLUGIN_CAPABILITIES"] = json.dumps(capabilities or [])
        env["TANDEM_PLUGIN_DATA"] = self.tmp.name
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        self.proc = subprocess.Popen(
            [sys.executable, "main.py"],
            cwd=folder,
            env=env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        self._id = 0

    def request(self, method: str, params: dict | None = None, host_answers: dict | None = None) -> dict:
        self._id += 1
        req_id = self._id
        assert self.proc.stdin is not None and self.proc.stdout is not None
        self.proc.stdin.write(
            json.dumps({"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}}) + "\n"
        )
        self.proc.stdin.flush()
        while True:
            line = self.proc.stdout.readline()
            if not line:
                err = self.proc.stderr.read() if self.proc.stderr else ""
                raise AssertionError(f"plugin exited before answering {method}: {err}")
            msg = json.loads(line)
            if "method" in msg and "id" in msg:
                # Plugin-to-host callback (e.g., tandem/settings)
                answer = (host_answers or {}).get(msg["method"])
                if answer is None:
                    reply = {"jsonrpc": "2.0", "id": msg["id"], "error": {"code": -32001, "message": "refused"}}
                else:
                    reply = {"jsonrpc": "2.0", "id": msg["id"], "result": answer}
                self.proc.stdin.write(json.dumps(reply) + "\n")
                self.proc.stdin.flush()
                continue
            if msg.get("id") == req_id:
                return msg

    def close(self) -> None:
        if self.proc.stdin:
            self.proc.stdin.close()
        self.proc.wait(timeout=5)
        if self.proc.stdout:
            self.proc.stdout.close()
        if self.proc.stderr:
            self.proc.stderr.close()
        self.tmp.cleanup()


class TestBlueprints(unittest.TestCase):
    def test_check_all_and_catalog(self) -> None:
        res = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "check_all.py")], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        cat = subprocess.run(
            [sys.executable, os.path.join(ROOT, "tools", "build_catalog.py"), "--check"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(cat.returncode, 0, cat.stdout + cat.stderr)

    def test_tool_blueprint_stdio(self) -> None:
        p = _StdioPlugin(os.path.join(TEMPLATES, "tool-blueprint"), settings={"prefix": "hi: "})
        try:
            init = p.request("initialize", {"protocolVersion": "2025-06-18"})
            self.assertIn("result", init)
            listed = p.request("tools/list")
            self.assertEqual([t["name"] for t in listed["result"]["tools"]], ["echo"])
            ok = p.request("tools/call", {"name": "echo", "arguments": {"text": "world"}})
            self.assertFalse(ok["result"].get("isError", False))
            self.assertEqual(ok["result"]["content"][0]["text"], "hi: world")
            bad = p.request("tools/call", {"name": "echo", "arguments": {"text": "   "}})
            self.assertTrue(bad["result"]["isError"])
        finally:
            p.close()

    def test_hook_blueprint_stdio(self) -> None:
        p = _StdioPlugin(
            os.path.join(TEMPLATES, "hook-blueprint"),
            settings={"filename": "events.jsonl"},
            capabilities=["prompts:meta"],
        )
        try:
            self.assertIn("result", p.request("initialize", {"protocolVersion": "2025-06-18"}))
            ans = p.request(
                "hooks/call",
                {
                    "hook": "finished",
                    "stage": "request.finished",
                    "mode": "on",
                    "payload": "meta",
                    "event": {"id": "req-1", "model": "test-model", "tokens": 42, "ms": 120},
                },
            )
            self.assertEqual(ans["result"]["action"], "continue")
            logged = os.path.join(p.tmp.name, "events.jsonl")
            self.assertTrue(os.path.isfile(logged))
            with open(logged, encoding="utf-8") as fh:
                row = json.loads(fh.read().strip())
            self.assertEqual(row["id"], "req-1")
            self.assertEqual(row["tokens"], 42)
        finally:
            p.close()

    def test_provider_blueprint_stdio(self) -> None:
        p = _StdioPlugin(
            os.path.join(TEMPLATES, "provider-blueprint"),
            capabilities=["prompts:redacted", "settings:read"],
        )
        try:
            self.assertIn("result", p.request("initialize", {"protocolVersion": "2025-06-18"}))
            live_settings = {"settings": {"rules": [{"label": "code", "words": ["pytest"]}]}}
            hit = p.request(
                "decision/ask",
                {
                    "provider": "rules",
                    "question": "classify",
                    "options": ["chat", "code"],
                    "payload": "redacted",
                    "input": {"text": "pytest failed on line 10"},
                },
                host_answers={"tandem/settings": live_settings},
            )
            self.assertEqual(hit["result"]["label"], "code")
            miss = p.request(
                "decision/ask",
                {
                    "provider": "rules",
                    "question": "classify",
                    "options": ["chat", "code"],
                    "payload": "redacted",
                    "input": {"text": "hello there"},
                },
                host_answers={"tandem/settings": live_settings},
            )
            self.assertEqual(miss["result"]["label"], "chat")
        finally:
            p.close()

    def test_panel_blueprint_stdio(self) -> None:
        p = _StdioPlugin(
            os.path.join(TEMPLATES, "panel-blueprint"),
            settings={"headline": "Live check"},
            capabilities=["settings:read"],
        )
        try:
            self.assertIn("result", p.request("initialize", {"protocolVersion": "2025-06-18"}))
            ans = p.request("tools/call", {"name": "ping_status", "arguments": {"label": "ci"}})
            data = ans["result"]["structuredContent"]
            self.assertEqual(data["headline"], "Live check")
            self.assertEqual(data["label"], "ci")
            self.assertEqual(data["capabilities"], ["settings:read"])
        finally:
            p.close()

    def test_scaffold_and_wheel(self) -> None:
        with tempfile.TemporaryDirectory(prefix="tandem-scaffold-") as tmp:
            scaf = subprocess.run(
                [
                    sys.executable,
                    os.path.join(ROOT, "tools", "new_plugin.py"),
                    "sample-tool",
                    "--template",
                    "tool-blueprint",
                    "--out-dir",
                    tmp,
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(scaf.returncode, 0, scaf.stdout + scaf.stderr)
            plugin_dir = os.path.join(tmp, "sample-tool")
            chk = subprocess.run(
                [sys.executable, os.path.join(ROOT, "tools", "check_all.py"), plugin_dir],
                capture_output=True,
                text=True,
            )
            self.assertEqual(chk.returncode, 0, chk.stdout + chk.stderr)
            whl = subprocess.run(
                [sys.executable, os.path.join(ROOT, "tools", "build_wheel.py"), plugin_dir, "--out", tmp],
                capture_output=True,
                text=True,
            )
            self.assertEqual(whl.returncode, 0, whl.stdout + whl.stderr)
            wheel_path = whl.stdout.strip()
            self.assertTrue(os.path.isfile(wheel_path))
            with zipfile.ZipFile(wheel_path) as zf:
                names = set(zf.namelist())
                self.assertIn("sample-tool/plugin.json", names)
                self.assertIn("sample-tool/main.py", names)
                self.assertIn("sample_tool-0.1.0.dist-info/RECORD", names)


if __name__ == "__main__":
    unittest.main()
