#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Comprehensive unittest regression suite for PocketMCP-G v5.0.0 server, installer, and Agent-VScreen zero-Origin relay."""

import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT_REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_REPO / "server"))
import pocket_mcp_server as srv  # noqa: E402

INSTALLER = ROOT_REPO / "server" / "install_termux.sh"
SERVER_PY = ROOT_REPO / "server" / "pocket_mcp_server.py"
SNAKE_RE = re.compile(r"^[a-z][a-z0-9_]*$")
MOCK_JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF_MOCK_VSCREEN_SHOT\xff\xd9"
MOCK_VS_CODE = "avc_demo123"
MOCK_VS_TID = "tid42"
MOCK_VS_TOKEN = "avs_tid42_secret_xyz987"


def rpc_post(port: int, token: str | None, payload: object, headers: dict | None = None, path: str = "/mcp"):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    body = payload if isinstance(payload, (bytes, bytearray)) else json.dumps(payload).encode("utf-8")
    hdrs = {"Content-Type": "application/json", "Content-Length": str(len(body))}
    if token is not None:
        hdrs["Authorization"] = f"Bearer {token}"
    if headers:
        hdrs.update(headers)
    conn.request("POST", path, body=body, headers=hdrs)
    resp = conn.getresponse()
    raw = resp.read()
    resp_hdrs = {k.lower(): v for k, v in resp.getheaders()}
    status = resp.status
    conn.close()
    return status, resp_hdrs, (json.loads(raw.decode("utf-8")) if raw else None)


def http_get(port: int, path: str, token: str | None = None, headers: dict | None = None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    hdrs = {}
    if token is not None:
        hdrs["Authorization"] = f"Bearer {token}"
    if headers:
        hdrs.update(headers)
    conn.request("GET", path, headers=hdrs)
    resp = conn.getresponse()
    raw = resp.read()
    resp_hdrs = {k.lower(): v for k, v in resp.getheaders()}
    status = resp.status
    conn.close()
    return status, resp_hdrs, raw


def start_mock_vscreen():
    state = {"requests": [], "port": 0}

    class MockVScreenHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args):
            pass

        def _send(self, code: int, body: bytes, ctype: str = "application/json; charset=utf-8"):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if body:
                try:
                    self.wfile.write(body)
                except (BrokenPipeError, ConnectionResetError):
                    pass

        def _send_json(self, code: int, obj: dict):
            self._send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"))

        def _record_and_check_origin(self, method: str, body: bytes = b"") -> bool:
            hdrs = {k.lower(): v for k, v in self.headers.items()}
            state["requests"].append({
                "method": method,
                "path": self.path,
                "headers": hdrs,
                "body": body,
            })
            if "origin" in hdrs:
                self._send_json(403, {"ok": False, "code": "BROWSER_REFUSED", "error": "Origin rejected"})
                return False
            return True

        def do_GET(self):
            if not self._record_and_check_origin("GET"):
                return
            u = urlparse(self.path)
            if u.path == "/v2/ping":
                qs = parse_qs(u.query)
                me = qs.get("me", [""])[0]
                self._send_json(200, {
                    "ok": True,
                    "app": "agent-vscreen",
                    "version": "2.0.0",
                    "me_match": (me == MOCK_VS_TID),
                })
                return
            if u.path.startswith("/v2/shot/"):
                if self.headers.get("Authorization") != f"Bearer {MOCK_VS_TOKEN}":
                    self._send_json(401, {"ok": False, "code": "UNAUTHORIZED"})
                    return
                name = u.path[len("/v2/shot/"):]
                if name == "demo_1.jpg":
                    self._send(200, MOCK_JPEG, "image/jpeg")
                elif name == "huge.jpg":
                    self._send(200, b"J" * (srv.VS_SHOT_MAX + 32), "image/jpeg")
                else:
                    self._send_json(404, {"ok": False, "code": "NOT_FOUND"})
                return
            self._send_json(404, {"ok": False, "code": "NOT_FOUND"})

        def do_POST(self):
            n = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(n) if n > 0 else b""
            if not self._record_and_check_origin("POST", raw):
                return
            u = urlparse(self.path)
            try:
                data = json.loads(raw.decode("utf-8")) if raw else {}
            except Exception:
                self._send_json(400, {"ok": False, "code": "BAD_JSON"})
                return
            if u.path == "/v2/pair/exchange":
                if u.query:
                    self._send_json(400, {"ok": False, "code": "QUERY_FORBIDDEN"})
                    return
                if data.get("code") == MOCK_VS_CODE:
                    self._send_json(200, {
                        "ok": True,
                        "token": MOCK_VS_TOKEN,
                        "token_id": MOCK_VS_TID,
                        "level": "full",
                    })
                else:
                    self._send_json(403, {
                        "ok": False,
                        "code": "BAD_CODE",
                        "error": f"invalid code {data.get('code')}",
                    })
                return
            if u.path == "/v2/run":
                if self.headers.get("Authorization") != f"Bearer {MOCK_VS_TOKEN}":
                    self._send_json(401, {"ok": False, "code": "UNAUTHORIZED"})
                    return
                cmd = data.get("cmd", "")
                p = state["port"]
                if cmd == "launch 设置":
                    self._send_json(200, {
                        "ok": True,
                        "text": "STATUS: launched\n<screen-data>\n设置 | WLAN | 蓝牙\n</screen-data>\nACTION: open settings\nNEXT: tap WLAN",
                        "images": [
                            f"http://127.0.0.1:{p}/v2/shot/demo_1.jpg",
                            "https://evil.example:18765/v2/shot/evil.jpg",
                            "http://127.0.0.1:9999/v2/shot/badport.jpg",
                            f"http://127.0.0.1:{p}/v2/shot/../escape.jpg",
                        ],
                    })
                elif cmd == "many_shots":
                    self._send_json(200, {
                        "ok": True,
                        "text": "frames ready",
                        "images": [f"http://127.0.0.1:{p}/v2/shot/s{i}.png" for i in range(6)],
                    })
                elif cmd == "confirm_fail":
                    self._send_json(200, {
                        "ok": False,
                        "code": "CONFIRM_PENDING",
                        "next": "user_on_phone",
                        "text": "Waiting for confirmation on phone",
                    })
                else:
                    self._send_json(200, {
                        "ok": True,
                        "text": f"OK: {cmd}",
                        "screen": {"image": f"http://127.0.0.1:{p}/v2/shot/scr_1.webp"},
                    })
                return
            self._send_json(404, {"ok": False, "code": "NOT_FOUND"})

    httpd = None
    for port in range(srv.VS_LO, srv.VS_HI + 1):
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", port), MockVScreenHandler)
            httpd.daemon_threads = True
            state["port"] = port
            break
        except OSError:
            continue
    if httpd is None:
        raise unittest.SkipTest("No free port in 18765..18774 for mock Agent-VScreen")
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, f"http://127.0.0.1:{state['port']}", state


class TestPocketMCPServerV2(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.outside = tempfile.TemporaryDirectory()
        self.root = os.path.realpath(self.tmp.name)
        self.out_dir = os.path.realpath(self.outside.name)
        self.token = "tok_test_secret_9876543210"
        self.vs_tok_file = os.path.join(self.out_dir, "vs_token")
        self.cfg = srv.ServerConfig(
            root=self.root, token=self.token, enable_shell=False, backup=False,
            vscreen_url="", vscreen_token_file=self.vs_tok_file,
        )
        self.httpd = srv.PocketMCPServer(("127.0.0.1", 0), self.cfg)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        srv._VS_CACHE.clear()
        srv._LC.clear()
        self.tmp.cleanup()
        self.outside.cleanup()

    def call_tool(self, name: str, args: dict | None = None, cfg: srv.ServerConfig | None = None):
        target_cfg = cfg or self.cfg
        status, resp = srv.dispatch_rpc(
            target_cfg,
            {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args}},
        )
        self.assertEqual(status, 200)
        res = resp["result"]
        return res["content"][0]["text"], res["isError"]

    def test_metadata_and_specs_contract(self):
        self.assertEqual(srv.PROTOCOL, "2025-11-25")
        self.assertEqual(srv.NAME, "pocket-mcp-g")
        self.assertEqual(srv.VERSION, "5.5.0")
        self.assertEqual(len(srv.TOOL_SPECS), 12)
        expected_tiers = {
            "fs_list": (True, False), "fs_read": (True, False), "fs_search": (True, False),
            "fs_stat": (True, False), "phone_info": (True, False),
            "fs_write": (False, False), "fs_patch": (False, False), "fs_mkdir": (False, False),
            "fs_delete": (False, True), "shell_run": (False, True),
            "phone_vscreen": (False, False), "phone_vscreen_pair": (False, True),
        }
        actual = {t["name"]: (t["readOnly"], t["destructive"]) for t in srv.TOOL_SPECS}
        self.assertEqual(actual, expected_tiers)
        for t in srv.TOOL_SPECS:
            self.assertRegex(t["name"], SNAKE_RE)
            for p in t["inputSchema"]["properties"]:
                self.assertRegex(p, SNAKE_RE)

    def test_size_budgets(self):
        self.assertLessEqual(SERVER_PY.stat().st_size, 19456)
        self.assertLessEqual(INSTALLER.stat().st_size, 3072)

    def test_health_unauthenticated_and_no_leaks(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.request("GET", "/health")
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8")
        conn.close()
        self.assertEqual(resp.status, 200)
        data = json.loads(raw)
        self.assertEqual(
            set(data.keys()),
            {"ok", "name", "version", "protocol", "root_name", "shell_enabled", "termux_api", "rtk", "vscreen_relay"},
        )
        self.assertTrue(data["ok"])
        self.assertTrue(data["vscreen_relay"])
        self.assertEqual(data["version"], "5.5.0")
        self.assertEqual(data["protocol"], "2025-11-25")
        self.assertNotIn(self.token, raw)
        self.assertNotIn(self.root, raw)

    def test_get_404(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.request("GET", "/nope")
        r = conn.getresponse(); r.read(); self.assertEqual(r.status, 404)
        conn.close()

    def test_cors_origins_and_preflight(self):
        good = [
            "https://gemini.google.com", "https://aistudio.google.com",
            "http://localhost", "http://localhost:8080",
            "http://127.0.0.1:1", "http://127.0.0.1:3847",
            "http://[::1]", "http://[::1]:65535",
        ]
        bad = [
            "https://evil.example", "https://gemini.google.com.evil.com",
            "http://localhost:0", "http://localhost:65536",
            "http://[::1]:99999", "https://localhost:3847", "*",
        ]
        for o in good:
            self.assertEqual(srv.allowed_origin(o), o)
        for o in bad:
            self.assertIsNone(srv.allowed_origin(o))

        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.request("OPTIONS", "/mcp", headers={
            "Origin": "https://gemini.google.com",
            "Access-Control-Request-Private-Network": "true",
        })
        r = conn.getresponse(); r.read()
        self.assertEqual(r.status, 204)
        self.assertEqual(r.getheader("Access-Control-Allow-Origin"), "https://gemini.google.com")
        self.assertEqual(r.getheader("Access-Control-Allow-Private-Network"), "true")
        self.assertNotEqual(r.getheader("Access-Control-Allow-Origin"), "*")

        conn.request("OPTIONS", "/mcp", headers={"Origin": "https://evil.example"})
        r2 = conn.getresponse(); r2.read()
        self.assertEqual(r2.status, 403)
        conn.close()

    def test_auth_and_early_reject_close(self):
        st, hdrs, _ = rpc_post(self.port, None, {"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        self.assertEqual(st, 401)
        self.assertEqual(hdrs.get("connection"), "close")

        st, hdrs, _ = rpc_post(self.port, "wrong", {"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        self.assertEqual(st, 401)
        self.assertEqual(hdrs.get("connection"), "close")

        st, hdrs, _ = rpc_post(self.port, self.token, {}, path="/wrong")
        self.assertEqual(st, 404)
        self.assertEqual(hdrs.get("connection"), "close")

        # Case-insensitive Bearer accepted
        st, _, body = rpc_post(
            self.port, None, {"jsonrpc": "2.0", "id": 9, "method": "initialize"},
            headers={"Authorization": f"bearer {self.token}"},
        )
        self.assertEqual(st, 200)
        self.assertEqual(body["result"]["protocolVersion"], "2025-11-25")
        self.assertEqual(body["result"]["serverInfo"]["version"], "5.5.0")

        # Raw socket 413 early reject without sending oversized payload
        with socket.create_connection(("127.0.0.1", self.port), timeout=3) as sock:
            req = (
                f"POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{self.port}\r\n"
                f"Authorization: Bearer {self.token}\r\n"
                f"Content-Length: {srv.MAX_BODY + 1}\r\n\r\n"
            ).encode("ascii")
            sock.sendall(req)
            data = sock.recv(4096).decode("utf-8", errors="replace")
        self.assertIn("413", data.splitlines()[0])
        self.assertIn("connection: close", data.lower())

        # Invalid Content-Length -> 400 + Connection: close
        with socket.create_connection(("127.0.0.1", self.port), timeout=3) as sock:
            req = (
                f"POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{self.port}\r\n"
                f"Authorization: Bearer {self.token}\r\n"
                f"Content-Length: abc\r\n\r\n"
            ).encode("ascii")
            sock.sendall(req)
            data = sock.recv(4096).decode("utf-8", errors="replace")
        self.assertIn("400", data.splitlines()[0])
        self.assertIn("connection: close", data.lower())

    def test_rpc_protocol_edge_cases(self):
        st, _, b = rpc_post(self.port, self.token, b"{bad json")
        self.assertEqual(st, 400)
        self.assertEqual(b["error"]["code"], -32700)

        st, _, b = rpc_post(self.port, self.token, [1, 2, 3])
        self.assertEqual(st, 400)
        self.assertEqual(b["error"]["code"], -32600)

        st, _, b = rpc_post(self.port, self.token, {"jsonrpc": "2.0", "method": "notifications/initialized"})
        self.assertEqual(st, 202)
        self.assertIsNone(b)

        st, _, b = rpc_post(self.port, self.token, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        self.assertEqual(st, 200)
        self.assertEqual(len(b["result"]["tools"]), 12)

        st, _, b = rpc_post(self.port, self.token, {"jsonrpc": "2.0", "id": 3, "method": "nope"})
        self.assertEqual(b["error"]["code"], -32601)

        st, _, b = rpc_post(self.port, self.token, {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "no_such"}})
        self.assertEqual(b["error"]["code"], -32602)

    def test_v2_self_correcting_bad_args(self):
        cases = [
            ("fs_patch", {"path": "a", "oldText": "x", "new_text": "y"}, "unknown arg"),
            ("fs_read", {"path": "a", "startLine": 1}, "unknown arg"),
            ("fs_list", {"recursive": True}, "unknown arg"),
            ("phone_info", {"verbose": True}, "unknown arg"),
            ("fs_search", {"query": "hi", "case_sensitive": "false"}, "must be boolean"),
            ("fs_list", {"depth": True}, "must be integer"),
            ("fs_read", {"path": "a", "start_line": "1"}, "must be integer"),
            ("fs_write", {"path": "a", "content": 123}, "must be string"),
            ("fs_read", {}, "missing required"),
            ("fs_patch", {"path": "a", "old_text": "x"}, "missing required"),
            ("fs_read", {"path": ""}, "must not be empty"),
            ("fs_search", {"query": ""}, "must not be empty"),
            ("fs_patch", {"path": "a", "old_text": "", "new_text": "z"}, "must not be empty"),
            ("fs_read", {"path": "a", "start_line": 10, "end_line": 5}, "end_line must be >= start_line"),
            ("phone_vscreen", {}, "missing required"),
            ("phone_vscreen", {"cmd": ""}, "must not be empty"),
            ("phone_vscreen", {"cmd": "status", "attach_shot": "yes"}, "must be boolean"),
        ]
        for tool, args, substr in cases:
            txt, is_err = self.call_tool(tool, args)
            self.assertTrue(is_err, f"{tool} {args} should error")
            self.assertTrue(txt.startswith(f"ERR bad_args({tool}): "), f"got: {txt}")
            self.assertIn(substr, txt)
            self.assertIn(f"Expected: {tool}(", txt)

    def test_path_security_and_symlink_escapes(self):
        out_file = os.path.join(self.out_dir, "secret.txt")
        Path(out_file).write_text("SECRET", encoding="utf-8")
        os.symlink(out_file, os.path.join(self.root, "link_out"))
        os.symlink(os.path.join(self.out_dir, "dangling"), os.path.join(self.root, "link_dangling"))
        os.symlink(self.out_dir, os.path.join(self.root, "dir_out"))

        for bad in ("/etc/passwd", "\\etc\\passwd", "..", "a/../../b", "a\x00b", "link_out", "link_dangling", "dir_out/new.txt"):
            with self.assertRaises(srv.ToolError, msg=f"should block {bad!r}"):
                srv.resolve_safe_path(self.root, bad)

    def test_fs_write_read_patch_stat_mkdir_list(self):
        txt, err = self.call_tool("fs_write", {"path": "sub/a.txt", "content": "x", "create_dirs": False})
        self.assertTrue(err)

        txt, err = self.call_tool("fs_write", {"path": "sub/a.txt", "content": "alpha\nbeta\nalpha\n"})
        self.assertFalse(err)
        self.assertIn("Wrote", txt)

        # Preserve st_mode on overwrite and refuse .bak symlink
        fpath = os.path.join(self.root, "sub", "a.txt")
        os.chmod(fpath, 0o751)
        bak_cfg = srv.ServerConfig(root=self.root, token=self.token, backup=True)
        txt, err = self.call_tool("fs_write", {"path": "sub/a.txt", "content": "line1\nline2\nline1\n"}, cfg=bak_cfg)
        self.assertFalse(err)
        self.assertIn("backup created", txt)
        self.assertEqual(stat.S_IMODE(os.stat(fpath).st_mode), 0o751)
        os.unlink(fpath + ".bak")
        os.symlink(os.path.join(self.out_dir, "pwn"), fpath + ".bak")
        txt, err = self.call_tool("fs_write", {"path": "sub/a.txt", "content": "nope"}, cfg=bak_cfg)
        self.assertTrue(err)
        self.assertIn("symlink", txt.lower())
        os.unlink(fpath + ".bak")

        # Empty content allowed
        _, err = self.call_tool("fs_write", {"path": "empty.txt", "content": ""})
        self.assertFalse(err)

        # fs_patch unique check + replace_all
        txt, err = self.call_tool("fs_patch", {"path": "sub/a.txt", "old_text": "line1", "new_text": "L1"})
        self.assertTrue(err)
        self.assertIn("matched 2 times", txt)
        txt, err = self.call_tool("fs_patch", {"path": "sub/a.txt", "old_text": "line1", "new_text": "L1", "replace_all": True})
        self.assertFalse(err)
        self.assertIn("2 replacement", txt)

        # fs_read lines + default end_line clamping + binary + >2MiB + 32KiB trunc
        txt, err = self.call_tool("fs_read", {"path": "sub/a.txt"})
        self.assertFalse(err)
        self.assertEqual(txt, "L1: L1\nL2: line2\nL3: L1")
        txt, err = self.call_tool("fs_read", {"path": "sub/a.txt", "start_line": 9_999_900})
        self.assertFalse(err)
        self.assertIn("total 3 lines", txt)

        Path(self.root, "bin.dat").write_bytes(b"abc\x00def")
        txt, err = self.call_tool("fs_read", {"path": "bin.dat"})
        self.assertTrue(err)
        self.assertIn("Binary", txt)

        Path(self.root, "huge.txt").write_bytes(b"a" * (srv.MAX_READ_FILE + 1))
        _, err = self.call_tool("fs_read", {"path": "huge.txt"})
        self.assertTrue(err)

        Path(self.root, "wide.txt").write_text("你" * 20000, encoding="utf-8")
        txt, err = self.call_tool("fs_read", {"path": "wide.txt"})
        self.assertFalse(err)
        self.assertLessEqual(len(txt.encode("utf-8")), srv.MAX_READ_OUT)
        self.assertIn("[truncated]", txt)

        # fs_mkdir & fs_stat & fs_list skipping .git / node_modules / __pycache__
        _, err = self.call_tool("fs_mkdir", {"path": "d1/d2"})
        self.assertFalse(err)
        _, err = self.call_tool("fs_mkdir", {"path": "empty.txt"})
        self.assertTrue(err)
        txt, err = self.call_tool("fs_stat", {"path": "sub/a.txt"})
        self.assertFalse(err)
        self.assertEqual(json.loads(txt)["type"], "file")
        for skip in (".git", "node_modules", "__pycache__"):
            os.makedirs(os.path.join(self.root, skip))
            Path(self.root, skip, "hidden.txt").write_text("needle", encoding="utf-8")
        txt, err = self.call_tool("fs_list", {"depth": 3})
        self.assertFalse(err)
        for skip in (".git", "node_modules", "__pycache__"):
            self.assertNotIn(skip, txt)

    def test_fs_search_and_fifo_safety(self):
        Path(self.root, "hello_world.txt").write_text("Hello Needle\n", encoding="utf-8")
        Path(self.root, "big.txt").write_bytes(b"Needle" * (srv.MAX_SEARCH_FILE // 6 + 5))
        os.makedirs(os.path.join(self.root, ".git"))
        Path(self.root, ".git", "needle.txt").write_text("Needle", encoding="utf-8")
        fifo = os.path.join(self.root, "pipe_needle")
        if hasattr(os, "mkfifo"):
            os.mkfifo(fifo)

        txt, err = self.call_tool("fs_search", {"query": "needle"})
        self.assertFalse(err)
        self.assertIn("[content] hello_world.txt:L1:", txt)
        self.assertNotIn(".git", txt)
        self.assertNotIn("big.txt", txt)

        txt, err = self.call_tool("fs_search", {"query": "needle", "case_sensitive": True})
        self.assertFalse(err)
        self.assertNotIn("hello_world.txt", txt)

    def test_fs_delete_safety(self):
        Path(self.root, "keep.txt").write_text("k", encoding="utf-8")
        os.symlink(os.path.join(self.root, "keep.txt"), os.path.join(self.root, "in_link"))
        os.symlink(os.path.join(self.out_dir, "nope"), os.path.join(self.root, "esc_link"))
        os.makedirs(os.path.join(self.root, "nonempty"))
        Path(self.root, "nonempty", "f").write_text("1", encoding="utf-8")
        os.makedirs(os.path.join(self.root, "emptydir"))

        for bad in (".", "./.", "nonempty", "esc_link"):
            _, err = self.call_tool("fs_delete", {"path": bad})
            self.assertTrue(err, f"should refuse deleting {bad}")

        # In-root symlink deletes link only, keeps target
        _, err = self.call_tool("fs_delete", {"path": "in_link"})
        self.assertFalse(err)
        self.assertTrue(os.path.exists(os.path.join(self.root, "keep.txt")))

        _, err = self.call_tool("fs_delete", {"path": "emptydir"})
        self.assertFalse(err)
        self.assertFalse(os.path.exists(os.path.join(self.root, "emptydir")))

    def test_phone_info_and_shell_run(self):
        txt, err = self.call_tool("phone_info", {})
        self.assertFalse(err)
        info = json.loads(txt)
        self.assertFalse(info["shell_enabled"])
        self.assertIn("termux_api", info["tools"])

        # Disabled by default
        txt, err = self.call_tool("shell_run", {"command": "echo hi"})
        self.assertTrue(err)
        self.assertIn("--enable-shell", txt)

        sh_cfg = srv.ServerConfig(root=self.root, token=self.token, enable_shell=True)
        txt, err = self.call_tool("shell_run", {"command": "echo hello_v2"}, cfg=sh_cfg)
        self.assertFalse(err)
        self.assertIn("exit_code: 0", txt)
        self.assertIn("hello_v2", txt)

        txt, err = self.call_tool("shell_run", {"command": "exit 7"}, cfg=sh_cfg)
        self.assertTrue(err)
        self.assertIn("exit_code: 7", txt)

        txt, err = self.call_tool("shell_run", {"command": "sleep 3", "timeout_sec": 1}, cfg=sh_cfg)
        self.assertTrue(err)
        self.assertIn("timeout", txt)

        for dangerous in (
            "rm -rf /", "rm -rf /*", "rm -rf ~", "rm -rf $HOME",
            "rm --no-preserve-root -r /tmp/x", "mkfs.ext4 /dev/sda1",
            "dd if=/dev/zero of=out", ":(){ :|:& };:",
            "chmod -R 777 /", "chown -R root:root /", "echo x > /dev/sda",
        ):
            txt, err = self.call_tool("shell_run", {"command": dangerous}, cfg=sh_cfg)
            self.assertTrue(err, f"must block: {dangerous}")
            self.assertIn("guard", txt)

    def test_token_file_and_cli_bind_guard(self):
        tf = os.path.join(self.root, "cfg", "token")
        tok, created = srv.load_or_create_token(None, tf)
        self.assertTrue(created)
        self.assertGreater(len(tok), 20)
        self.assertEqual(stat.S_IMODE(os.stat(tf).st_mode), 0o600)

        os.chmod(tf, 0o644)
        tok2, created2 = srv.load_or_create_token(None, tf)
        self.assertFalse(created2)
        self.assertEqual(tok, tok2)
        self.assertEqual(stat.S_IMODE(os.stat(tf).st_mode), 0o600)

        sym_tf = os.path.join(self.root, "sym_token")
        os.symlink(os.path.join(self.out_dir, "leak"), sym_tf)
        with self.assertRaises(OSError):
            srv.load_or_create_token(None, sym_tf)

        self.assertEqual(srv.main(["--host", "0.0.0.0", "--root", self.root]), 2)
        self.assertEqual(srv.main(["--root", os.path.join(self.root, "missing")]), 2)

    def test_ipv6_loopback(self):
        try:
            s6 = srv.PocketMCPServer(("::1", 0), self.cfg)
        except OSError:
            self.skipTest("IPv6 loopback unavailable in environment")
        try:
            self.assertEqual(s6.address_family, socket.AF_INET6)
            p6 = s6.server_address[1]
            t = threading.Thread(target=s6.serve_forever, daemon=True)
            t.start()
            conn = http.client.HTTPConnection("::1", p6, timeout=3)
            conn.request("GET", "/health")
            r = conn.getresponse(); r.read(); self.assertEqual(r.status, 200)
            conn.close()
        finally:
            s6.shutdown()
            s6.server_close()

    def test_install_termux_script(self):
        with tempfile.TemporaryDirectory() as fake_home:
            env = {**os.environ, "HOME": fake_home}
            # Explicit nonexistent --root must fail with 2 (never fallback)
            r = subprocess.run(["bash", str(INSTALLER), "--root", f"{fake_home}/missing", "--no-start"],
                               env=env, capture_output=True, text=True)
            self.assertEqual(r.returncode, 2)
            self.assertIn("does not exist", r.stderr)

            # Invalid / missing args
            for bad_args in (["--root"], ["--port"], ["--port", "0"], ["--port", "65536"], ["--port", "abc"], ["--bad"]):
                rb = subprocess.run(["bash", str(INSTALLER), *bad_args], env=env, capture_output=True, text=True)
                self.assertEqual(rb.returncode, 2, f"expected rc=2 for {bad_args}")

            # Implicit fallback workspace without ~/storage/shared
            r = subprocess.run(["bash", str(INSTALLER), "--port", "4001", "--enable-shell", "--backup", "--no-start"],
                               env=env, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn("http://127.0.0.1:4001", r.stdout)
            self.assertNotIn("http://127.0.0.1:4001/mcp", r.stdout)
            self.assertIn("--enable-shell --backup", r.stdout)
            self.assertIn("zero-Origin", r.stdout)
            self.assertTrue(os.path.isdir(f"{fake_home}/pocket-mcp-workspace"))
            tf = f"{fake_home}/.config/pocket-mcp-g/token"
            self.assertEqual(stat.S_IMODE(os.stat(tf).st_mode), 0o600)

            # With ~/storage/shared -> Documents/pocket-mcp (not DCIM)
            os.makedirs(f"{fake_home}/storage/shared")
            r2 = subprocess.run(["bash", str(INSTALLER), "--no-start"], env=env, capture_output=True, text=True)
            self.assertEqual(r2.returncode, 0, r2.stderr)
            self.assertIn("storage/shared/Documents/pocket-mcp", r2.stdout)
            self.assertNotIn("DCIM", r2.stdout)

    def test_install_termux_all_storage_requires_shared(self):
        with tempfile.TemporaryDirectory() as fake_home:
            env = {**os.environ, "HOME": fake_home}
            r = subprocess.run(["bash", str(INSTALLER), "--all-storage", "--no-start"],
                               env=env, capture_output=True, text=True)
            self.assertEqual(r.returncode, 2)
            self.assertIn(
                "Error: --all-storage requires shared storage. Run 'termux-setup-storage' first.",
                r.stderr,
            )
            self.assertFalse(os.path.exists(f"{fake_home}/pocket-mcp-workspace"))

    def test_install_termux_all_storage_with_shared(self):
        with tempfile.TemporaryDirectory() as fake_home:
            shared = f"{fake_home}/storage/shared"
            os.makedirs(shared)
            env = {**os.environ, "HOME": fake_home}
            r = subprocess.run(["bash", str(INSTALLER), "--all-storage", "--no-start"],
                               env=env, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn(
                "[!] --all-storage exposes shared storage (/storage/emulated/0). Android/data remains isolated by OS.",
                r.stdout,
            )
            self.assertIn(f"(Root: {shared})", r.stdout)
            self.assertNotIn("Documents/pocket-mcp", r.stdout)

    def test_install_termux_all_storage_mutex_with_root(self):
        with tempfile.TemporaryDirectory() as fake_home:
            os.makedirs(f"{fake_home}/storage/shared")
            custom = f"{fake_home}/custom"
            os.makedirs(custom)
            env = {**os.environ, "HOME": fake_home}
            for args in (
                ["--all-storage", "--root", custom, "--no-start"],
                ["--root", custom, "--all-storage", "--no-start"],
            ):
                r = subprocess.run(["bash", str(INSTALLER), *args],
                                   env=env, capture_output=True, text=True)
                self.assertEqual(r.returncode, 2, f"expected rc=2 for {args}")
                self.assertIn("Error:", r.stderr)

    # --- v5.0.0 Agent-VScreen zero-Origin relay tests ---

    def test_vscreen_url_guard_and_cmd_classifier(self):
        for good in (
            "http://127.0.0.1:18765",
            "http://127.0.0.1:18774",
            "http://localhost:18765",
            "http://localhost:18774",
            "http://127.0.0.1:18768/v2/shot/demo_1.jpg",
        ):
            self.assertTrue(srv.is_safe_vscreen_url(good), f"should allow {good}")

        for bad in (
            "", None, 123,
            "https://127.0.0.1:18765",
            "https://evil.com:18765",
            "http://evil.com:18765",
            "http://169.254.169.254:18765",
            "http://127.0.0.1.evil.com:18765",
            "http://[::1]:18765",
            "http://127.0.0.1",
            "http://127.0.0.1:9999",
            "http://127.0.0.1:18764",
            "http://127.0.0.1:18775",
            "http://u:p@127.0.0.1:18765",
            "http://@127.0.0.1:18765",
            "http://127.0.0.1:18765\r\nX: y",
        ):
            self.assertFalse(srv.is_safe_vscreen_url(bad), f"should reject {bad!r}")

        for ro in (
            "status", "  vscreen status  ", "diag", "apps", "permissions",
            "events", "tasks", "guide", "remembered", "help", "look", "zoom 1",
            "frames", "act", "vscreen act", "sound", "sound list",
            "keep", "keep list", "schedule", "schedule list",
            "note", "note list", "note show fix", "task 42", "task",
        ):
            self.assertEqual(srv.classify_vscreen_cmd(ro), "readOnly", f"expected readOnly: {ro!r}")

        for wr in (
            "launch 设置", "act tap 100 200", "stop", "handoff out",
            "sound mute", "keep add wifi", "schedule add 9am",
            "note add hello", "task cancel 42", "task 42 cancel", "",
        ):
            self.assertEqual(srv.classify_vscreen_cmd(wr), "write", f"expected write: {wr!r}")

        for dest in (
            "stop --force", "vscreen stop -f", "stop --all --force",
            "handoff in", "vscreen handoff in now",
            "fix", "elevate", "reset", "revoke",
        ):
            self.assertEqual(srv.classify_vscreen_cmd(dest), "destructive", f"expected destructive: {dest!r}")

    def test_vscreen_pair_exchange_code_zero_origin_and_redaction(self):
        mock, vs_url, state = start_mock_vscreen()
        try:
            cfg = srv.ServerConfig(root=self.root, token=self.token, vscreen_url=vs_url, vscreen_token_file=self.vs_tok_file)
            txt, err = self.call_tool("phone_vscreen_pair", {"code": MOCK_VS_CODE}, cfg=cfg)
            self.assertFalse(err, txt)
            data = json.loads(txt)
            self.assertTrue(data["ok"])
            self.assertTrue(data["paired"])
            self.assertEqual(data["url"], vs_url)
            self.assertEqual(data["token_id"], MOCK_VS_TID)
            self.assertEqual(data["level"], "full")
            # Plaintext token and pairing code must NEVER appear in response
            self.assertNotIn(MOCK_VS_TOKEN, txt)
            self.assertNotIn("secret_xyz987", txt)
            self.assertNotIn(MOCK_VS_CODE, txt)

            # Token file written atomically with mode 0600
            self.assertEqual(stat.S_IMODE(os.stat(self.vs_tok_file).st_mode), 0o600)
            self.assertEqual(Path(self.vs_tok_file).read_text(encoding="utf-8").strip(), MOCK_VS_TOKEN)

            # Verify mock saw POST /v2/pair/exchange with JSON body, NO query string, NO Origin
            ex_reqs = [r for r in state["requests"] if r["method"] == "POST"]
            self.assertEqual(len(ex_reqs), 1)
            self.assertEqual(ex_reqs[0]["path"], "/v2/pair/exchange")
            self.assertNotIn("origin", ex_reqs[0]["headers"])
            self.assertEqual(json.loads(ex_reqs[0]["body"].decode("utf-8")), {"code": MOCK_VS_CODE})

            # Failed exchange must also redact pairing code
            txt_bad, err_bad = self.call_tool("phone_vscreen_pair", {"code": "avc_wrong_secret"}, cfg=cfg)
            self.assertTrue(err_bad)
            self.assertNotIn("avc_wrong_secret", txt_bad)
        finally:
            mock.shutdown()
            mock.server_close()

    def test_vscreen_pair_manual_token_status_and_unsafe_url(self):
        mock, vs_url, _ = start_mock_vscreen()
        try:
            cfg = srv.ServerConfig(root=self.root, token=self.token, vscreen_url=vs_url, vscreen_token_file=self.vs_tok_file)
            # Unsafe URL rejected
            _, err_u = self.call_tool("phone_vscreen_pair", {"url": "http://169.254.169.254:18765"}, cfg=cfg)
            self.assertTrue(err_u)

            # Unpaired status
            txt0, err0 = self.call_tool("phone_vscreen_pair", {}, cfg=cfg)
            self.assertFalse(err0)
            self.assertFalse(json.loads(txt0)["paired"])

            # Direct token write without echo
            txt1, err1 = self.call_tool("phone_vscreen_pair", {"token": MOCK_VS_TOKEN}, cfg=cfg)
            self.assertFalse(err1, txt1)
            self.assertNotIn(MOCK_VS_TOKEN, txt1)
            self.assertNotIn("secret_xyz987", txt1)
            self.assertTrue(json.loads(txt1)["paired"])
            self.assertEqual(stat.S_IMODE(os.stat(self.vs_tok_file).st_mode), 0o600)
        finally:
            mock.shutdown()
            mock.server_close()

    def test_vscreen_run_launch_shots_and_unpaired_guard(self):
        mock, vs_url, state = start_mock_vscreen()
        try:
            cfg = srv.ServerConfig(root=self.root, token=self.token, vscreen_url=vs_url, vscreen_token_file=self.vs_tok_file)
            # Unpaired error first
            txt_u, err_u = self.call_tool("phone_vscreen", {"cmd": "status"}, cfg=cfg)
            self.assertTrue(err_u)
            self.assertIn("phone_vscreen_pair", txt_u)

            # Pair then launch
            _, err_p = self.call_tool("phone_vscreen_pair", {"code": MOCK_VS_CODE}, cfg=cfg)
            self.assertFalse(err_p)
            state["requests"].clear()

            txt, err = self.call_tool("phone_vscreen", {"cmd": "launch 设置"}, cfg=cfg)
            self.assertFalse(err, txt)
            self.assertIn("<screen-data>", txt)
            self.assertIn("设置 | WLAN | 蓝牙", txt)
            self.assertIn("</screen-data>", txt)
            self.assertIn("[vscreen_shots: demo_1.jpg]", txt)
            self.assertNotIn("evil.jpg", txt)
            self.assertNotIn("badport.jpg", txt)
            self.assertNotIn("escape.jpg", txt)

            self.assertEqual(len(state["requests"]), 1)
            rq = state["requests"][0]
            self.assertEqual(rq["path"], "/v2/run")
            self.assertNotIn("origin", rq["headers"])
            self.assertEqual(rq["headers"].get("authorization"), f"Bearer {MOCK_VS_TOKEN}")
            self.assertEqual(rq["headers"].get("x-vscreen-lang"), "zh")
            sent = json.loads(rq["body"].decode("utf-8"))
            self.assertEqual(sent["cmd"], "launch 设置")
            self.assertEqual(sent["session"], "pocketmcp")
            self.assertTrue(sent.get("request_id"))

            # attach_shot=False suppresses [vscreen_shots: ...]
            txt_ns, err_ns = self.call_tool("phone_vscreen", {"cmd": "launch 设置", "attach_shot": False}, cfg=cfg)
            self.assertFalse(err_ns)
            self.assertNotIn("[vscreen_shots:", txt_ns)

            # Max 4 shots cap
            txt_cap, err_cap = self.call_tool("phone_vscreen", {"cmd": "many_shots"}, cfg=cfg)
            self.assertFalse(err_cap)
            self.assertIn("[vscreen_shots: s0.png,s1.png,s2.png,s3.png]", txt_cap)
            self.assertNotIn("s4.png", txt_cap)
        finally:
            mock.shutdown()
            mock.server_close()

    def test_vscreen_run_failure_receipt(self):
        mock, vs_url, _ = start_mock_vscreen()
        try:
            cfg = srv.ServerConfig(root=self.root, token=self.token, vscreen_url=vs_url, vscreen_token_file=self.vs_tok_file)
            self.call_tool("phone_vscreen_pair", {"token": MOCK_VS_TOKEN}, cfg=cfg)
            txt, err = self.call_tool("phone_vscreen", {"cmd": "confirm_fail"}, cfg=cfg)
            self.assertTrue(err)
            self.assertIn("Waiting for confirmation on phone", txt)
            self.assertIn("[code=CONFIRM_PENDING next=user_on_phone]", txt)
        finally:
            mock.shutdown()
            mock.server_close()

    def test_vscreen_http_ping_endpoint_auth_and_no_leak(self):
        mock, vs_url, state = start_mock_vscreen()
        cfg = srv.ServerConfig(root=self.root, token=self.token, vscreen_url=vs_url, vscreen_token_file=self.vs_tok_file)
        s = srv.PocketMCPServer(("127.0.0.1", 0), cfg)
        p = s.server_address[1]
        t = threading.Thread(target=s.serve_forever, daemon=True)
        t.start()
        try:
            self.call_tool("phone_vscreen_pair", {"token": MOCK_VS_TOKEN}, cfg=cfg)
            state["requests"].clear()

            # Missing / wrong auth -> 401
            st, hdrs, _ = http_get(p, "/vscreen/ping")
            self.assertEqual(st, 401)
            self.assertEqual(hdrs.get("connection"), "close")
            st_w, _, _ = http_get(p, "/vscreen/ping", token="bad")
            self.assertEqual(st_w, 401)

            # Valid auth + allowlisted Origin -> echoed CORS, zero Origin forwarded to Agent-VScreen
            st2, hdrs2, raw = http_get(
                p, "/vscreen/ping", token=self.token,
                headers={"Origin": "https://gemini.google.com"},
            )
            self.assertEqual(st2, 200)
            self.assertEqual(hdrs2.get("access-control-allow-origin"), "https://gemini.google.com")
            self.assertNotEqual(hdrs2.get("access-control-allow-origin"), "*")
            body_s = raw.decode("utf-8")
            self.assertNotIn(MOCK_VS_TOKEN, body_s)
            self.assertNotIn("secret_xyz987", body_s)
            self.assertNotIn(self.token, body_s)
            d = json.loads(body_s)
            self.assertTrue(d["ok"])
            self.assertTrue(d["paired"])
            self.assertEqual(d["url"], vs_url)
            self.assertTrue(d["ping"]["me_match"])
            self.assertEqual(len(state["requests"]), 1)
            self.assertNotIn("origin", state["requests"][0]["headers"])
            self.assertIn(f"me={MOCK_VS_TID}", state["requests"][0]["path"])
        finally:
            s.shutdown()
            s.server_close()
            mock.shutdown()
            mock.server_close()

    def test_vscreen_http_shot_endpoint_auth_validation_and_limit(self):
        mock, vs_url, state = start_mock_vscreen()
        cfg = srv.ServerConfig(root=self.root, token=self.token, vscreen_url=vs_url, vscreen_token_file=self.vs_tok_file)
        s = srv.PocketMCPServer(("127.0.0.1", 0), cfg)
        p = s.server_address[1]
        t = threading.Thread(target=s.serve_forever, daemon=True)
        t.start()
        try:
            self.call_tool("phone_vscreen_pair", {"token": MOCK_VS_TOKEN}, cfg=cfg)
            state["requests"].clear()

            # Unauthenticated -> 401
            st0, hdrs0, _ = http_get(p, "/vscreen/shot/demo_1.jpg")
            self.assertEqual(st0, 401)
            self.assertEqual(hdrs0.get("connection"), "close")

            # Traversal & invalid names -> 400
            for bad_name in ("../secret.jpg", "a..b.jpg", "sub/a.jpg", "bad.svg", "%2e%2e/x.jpg", ""):
                stb, _, _ = http_get(p, f"/vscreen/shot/{bad_name}", token=self.token)
                self.assertEqual(stb, 400, f"expected 400 for {bad_name!r}")

            # Valid JPEG shot with zero Origin forwarded
            st, hdrs, raw = http_get(
                p, "/vscreen/shot/demo_1.jpg", token=self.token,
                headers={"Origin": "https://aistudio.google.com"},
            )
            self.assertEqual(st, 200)
            self.assertEqual(hdrs.get("content-type"), "image/jpeg")
            self.assertEqual(hdrs.get("access-control-allow-origin"), "https://aistudio.google.com")
            self.assertEqual(raw, MOCK_JPEG)
            self.assertEqual(len(state["requests"]), 1)
            self.assertNotIn("origin", state["requests"][0]["headers"])
            self.assertEqual(state["requests"][0]["headers"].get("authorization"), f"Bearer {MOCK_VS_TOKEN}")

            # >5 MiB shot -> 413
            st_big, _, _ = http_get(p, "/vscreen/shot/huge.jpg", token=self.token)
            self.assertEqual(st_big, 413)
        finally:
            s.shutdown()
            s.server_close()
            mock.shutdown()
            mock.server_close()

    def test_vscreen_auto_discovery_without_pinned_url(self):
        mock, vs_url, _ = start_mock_vscreen()
        try:
            # self.cfg has vscreen_url="" -> must auto-discover 127.0.0.1:18765..18774
            st, _, raw = http_get(self.port, "/vscreen/ping", token=self.token)
            self.assertEqual(st, 200)
            d = json.loads(raw.decode("utf-8"))
            self.assertTrue(d["ok"])
            self.assertEqual(d["url"], vs_url)
            self.assertFalse(d["paired"])
        finally:
            mock.shutdown()
            mock.server_close()

    def test_cli_rejects_unsafe_vscreen_url(self):
        for bad_url in (
            "http://169.254.169.254:18765",
            "https://127.0.0.1:18765",
            "http://127.0.0.1:9999",
            "http://u:p@127.0.0.1:18765",
            "http://127.0.0.1:18765/extra",
        ):
            rc = srv.main(["--root", self.root, "--vscreen-url", bad_url])
            self.assertNotEqual(rc, 0, f"expected non-zero rc for {bad_url}")

    def test_v54_fast_scandir_search_skips_binary_and_cache(self):
        import builtins
        import time
        from unittest import mock

        # Binary extension files with fake plain-text payload (no NUL bytes)
        Path(self.root, "banner_tok.png").write_text("BIN_PAYLOAD_TOK\n", encoding="utf-8")
        Path(self.root, "archive_tok.zip").write_text("BIN_PAYLOAD_TOK\n", encoding="utf-8")
        Path(self.root, "UPPER_TOK.PNG").write_text("BIN_PAYLOAD_TOK\n", encoding="utf-8")
        # Arbitrary extension binary caught by NUL byte check
        Path(self.root, "raw.dat").write_bytes(b"BIN_PAYLOAD_TOK\x00rest")
        # Real text files with ASCII & Unicode content
        Path(self.root, "notes.txt").write_text("Hello MagicToken here\n", encoding="utf-8")
        Path(self.root, "unicode.txt").write_text("Welcome to CAFÉ and ΩMEGA 设置\n", encoding="utf-8")

        # .cache and .venv must be skipped
        for skip_dir in (".cache", ".venv"):
            os.makedirs(os.path.join(self.root, skip_dir))
            Path(self.root, skip_dir, "hidden_tok.txt").write_text("MagicToken hidden\n", encoding="utf-8")

        # Symlink-escape directory & file pointing outside root must be skipped
        out_sub = os.path.join(self.out_dir, "escaped_sub")
        os.makedirs(out_sub)
        Path(out_sub, "secret_tok.txt").write_text("MagicToken outside\n", encoding="utf-8")
        os.symlink(out_sub, os.path.join(self.root, "esc_dir_tok"))
        os.symlink(os.path.join(out_sub, "secret_tok.txt"), os.path.join(self.root, "esc_file_tok.txt"))
        # In-root symlink loop must not recurse infinitely
        os.symlink(self.root, os.path.join(self.root, "self_loop"))

        # Track open() calls to prove binary extensions are skipped without open()
        opened = []
        real_open = builtins.open

        def spy_open(file, *args, **kwargs):
            opened.append(os.path.basename(str(file)))
            return real_open(file, *args, **kwargs)

        with mock.patch("builtins.open", side_effect=spy_open):
            txt_name, err = self.call_tool("fs_search", {"query": "tok"})
            self.assertFalse(err)
            self.assertIn("[name] banner_tok.png", txt_name)
            self.assertIn("[name] archive_tok.zip", txt_name)
            self.assertIn("[name] UPPER_TOK.PNG", txt_name)
            self.assertNotIn("[content] banner_tok.png", txt_name)
            self.assertNotIn("[content] archive_tok.zip", txt_name)
            self.assertNotIn("[content] UPPER_TOK.PNG", txt_name)
            self.assertNotIn("BIN_PAYLOAD_TOK", txt_name)
            self.assertNotIn(".cache", txt_name)
            self.assertNotIn(".venv", txt_name)
            self.assertNotIn("esc_dir_tok", txt_name)
            self.assertNotIn("esc_file_tok", txt_name)
            self.assertNotIn("secret_tok.txt", txt_name)

            txt_bin, err = self.call_tool("fs_search", {"query": "BIN_PAYLOAD_TOK"})
            self.assertFalse(err)
            self.assertEqual(txt_bin, "No matches.")

        for bname in ("banner_tok.png", "archive_tok.zip", "UPPER_TOK.PNG"):
            self.assertNotIn(bname, opened, f"binary file {bname} must not be opened")

        # ASCII case-insensitive vs case-sensitive
        txt_ai, err = self.call_tool("fs_search", {"query": "magictoken"})
        self.assertFalse(err)
        self.assertIn("[content] notes.txt:L1: Hello MagicToken here", txt_ai)
        self.assertNotIn(".cache", txt_ai)
        self.assertNotIn(".venv", txt_ai)
        self.assertNotIn("outside", txt_ai)

        txt_as, err = self.call_tool("fs_search", {"query": "magictoken", "case_sensitive": True})
        self.assertFalse(err)
        self.assertEqual(txt_as, "No matches.")

        # Unicode case-insensitive & CJK
        for uq in ("café", "ωmega", "设置"):
            txt_u, err = self.call_tool("fs_search", {"query": uq})
            self.assertFalse(err)
            self.assertIn("[content] unicode.txt:L1:", txt_u, f"expected Unicode match for {uq!r}")
        txt_us, err = self.call_tool("fs_search", {"query": "café", "case_sensitive": True})
        self.assertFalse(err)
        self.assertEqual(txt_us, "No matches.")

        # Simple timing benchmark on 150 temp files (nested mix of text + binary exts)
        bench_dir = os.path.join(self.root, "bench150")
        for g in range(5):
            os.makedirs(os.path.join(bench_dir, f"g{g}"))
        for i in range(150):
            sub = os.path.join(bench_dir, f"g{i % 5}")
            if i % 3 == 0:
                Path(sub, f"img_{i}.png").write_bytes(b"FAKE_PNG_NO_MATCH_NEEDLE_BENCH" * 4)
            elif i == 149:
                Path(sub, f"doc_{i}.txt").write_text("line alpha\nfound NEEDLE_BENCH_150 ok\n", encoding="utf-8")
            else:
                Path(sub, f"doc_{i}.txt").write_text(f"sample content file {i}\n" * 8, encoding="utf-8")

        t0 = time.perf_counter()
        txt_b, err = self.call_tool("fs_search", {"path": "bench150", "query": "needle_bench_150"})
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        self.assertFalse(err)
        self.assertIn("[content] bench150/g4/doc_149.txt:L2:", txt_b)
        self.assertNotIn(".png", txt_b)
        print(f" [bench 150 files: {elapsed_ms:.2f}ms]", end="", flush=True)


    def test_v55_list_cache_invalidation_and_parallel_search(self):
        import concurrent.futures
        from unittest import mock

        # 1. fs_list 2s TTL cache hit & expiry
        Path(self.root, "init.txt").write_text("hello\n", encoding="utf-8")
        srv._LC.clear()
        txt0, err = self.call_tool("fs_list", {"depth": 2})
        self.assertFalse(err)
        self.assertIn("init.txt", txt0)
        self.assertEqual(len(srv._LC), 1)

        # External write bypassing MCP should not appear during 2s TTL hit (and scandir not called)
        Path(self.root, "external_bypass.txt").write_text("bypass\n", encoding="utf-8")
        with mock.patch.object(os, "scandir", wraps=os.scandir) as spy_sd:
            txt_hit, err = self.call_tool("fs_list", {"depth": 2})
            self.assertFalse(err)
            self.assertEqual(txt_hit, txt0)
            self.assertNotIn("external_bypass.txt", txt_hit)
            self.assertEqual(spy_sd.call_count, 0)

        # Backdate TTL entry > 2s -> cache expires and refreshes
        for k, (ts_val, val) in list(srv._LC.items()):
            srv._LC[k] = (ts_val - 2.5, val)
        txt_exp, err = self.call_tool("fs_list", {"depth": 2})
        self.assertFalse(err)
        self.assertIn("external_bypass.txt", txt_exp)

        # 2. Instant cache invalidation on fs_write, fs_patch, fs_mkdir, fs_delete
        _, err = self.call_tool("fs_write", {"path": "written_v55.txt", "content": "alpha\n"})
        self.assertFalse(err)
        self.assertEqual(len(srv._LC), 0)
        txt_w, err = self.call_tool("fs_list", {"depth": 2})
        self.assertFalse(err)
        self.assertIn("written_v55.txt", txt_w)

        _, err = self.call_tool("fs_patch", {"path": "written_v55.txt", "old_text": "alpha", "new_text": "beta"})
        self.assertFalse(err)
        self.assertEqual(len(srv._LC), 0)

        # Re-populate cache then test fs_mkdir invalidation
        _, err = self.call_tool("fs_list", {"depth": 2})
        self.assertFalse(err)
        self.assertEqual(len(srv._LC), 1)
        _, err = self.call_tool("fs_mkdir", {"path": "dir_v55"})
        self.assertFalse(err)
        self.assertEqual(len(srv._LC), 0)
        txt_m, err = self.call_tool("fs_list", {"depth": 2})
        self.assertFalse(err)
        self.assertIn("dir_v55/", txt_m)

        # Test fs_delete invalidation
        _, err = self.call_tool("fs_delete", {"path": "written_v55.txt"})
        self.assertFalse(err)
        self.assertEqual(len(srv._LC), 0)
        txt_d, err = self.call_tool("fs_list", {"depth": 2})
        self.assertFalse(err)
        self.assertNotIn("written_v55.txt", txt_d)

        # 3. Parallel fs_search across 120 files (>= 24 candidates): deterministic sorted hits & max_results
        pdir = os.path.join(self.root, "par120")
        os.makedirs(pdir)
        expected_hits = []
        for i in range(120):
            fname = f"f_{i:03d}.txt"
            if i % 3 == 0:
                Path(pdir, fname).write_text(f"header {i}\nmatch PAR_NEEDLE_V55 idx={i}\n", encoding="utf-8")
                expected_hits.append(f"[content] par120/{fname}:L2: match PAR_NEEDLE_V55 idx={i}")
            else:
                Path(pdir, fname).write_text(f"plain file {i}\nno hit here\n", encoding="utf-8")

        with mock.patch.object(concurrent.futures, "ThreadPoolExecutor", wraps=concurrent.futures.ThreadPoolExecutor) as spy_tp:
            txt_p1, err = self.call_tool("fs_search", {"path": "par120", "query": "PAR_NEEDLE_V55", "max_results": 100})
            self.assertFalse(err)
            self.assertEqual(spy_tp.call_count, 1)
        lines_p1 = txt_p1.splitlines()
        self.assertEqual(lines_p1, expected_hits)

        # Repeated run must be byte-identical (deterministic order)
        txt_p2, err = self.call_tool("fs_search", {"path": "par120", "query": "PAR_NEEDLE_V55", "max_results": 100})
        self.assertFalse(err)
        self.assertEqual(txt_p2, txt_p1)

        # Respects max_results early stop in exact sorted order
        txt_lim, err = self.call_tool("fs_search", {"path": "par120", "query": "PAR_NEEDLE_V55", "max_results": 10})
        self.assertFalse(err)
        self.assertEqual(txt_lim.splitlines(), expected_hits[:10])

if __name__ == "__main__":
    unittest.main()
