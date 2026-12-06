#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Comprehensive unittest regression suite for PocketMCP-G v2.0 server, installer, and contract."""

import http.client
import json
import os
import re
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

ROOT_REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_REPO / "server"))
import pocket_mcp_server as srv  # noqa: E402

INSTALLER = ROOT_REPO / "server" / "install_termux.sh"
SERVER_PY = ROOT_REPO / "server" / "pocket_mcp_server.py"
SNAKE_RE = re.compile(r"^[a-z][a-z0-9_]*$")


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


class TestPocketMCPServerV2(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.outside = tempfile.TemporaryDirectory()
        self.root = os.path.realpath(self.tmp.name)
        self.out_dir = os.path.realpath(self.outside.name)
        self.token = "tok_test_secret_9876543210"
        self.cfg = srv.ServerConfig(root=self.root, token=self.token, enable_shell=False, backup=False)
        self.httpd = srv.PocketMCPServer(("127.0.0.1", 0), self.cfg)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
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
        self.assertEqual(srv.VERSION, "2.0.0")
        self.assertEqual(len(srv.TOOL_SPECS), 10)
        expected_tiers = {
            "fs_list": (True, False), "fs_read": (True, False), "fs_search": (True, False),
            "fs_stat": (True, False), "phone_info": (True, False),
            "fs_write": (False, False), "fs_patch": (False, False), "fs_mkdir": (False, False),
            "fs_delete": (False, True), "shell_run": (False, True),
        }
        actual = {t["name"]: (t["readOnly"], t["destructive"]) for t in srv.TOOL_SPECS}
        self.assertEqual(actual, expected_tiers)
        for t in srv.TOOL_SPECS:
            self.assertRegex(t["name"], SNAKE_RE)
            for p in t["inputSchema"]["properties"]:
                self.assertRegex(p, SNAKE_RE)

    def test_size_budgets(self):
        self.assertLessEqual(SERVER_PY.stat().st_size, 14500)
        self.assertLessEqual(INSTALLER.stat().st_size, 2400)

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
            {"ok", "name", "version", "protocol", "root_name", "shell_enabled", "termux_api", "rtk"},
        )
        self.assertTrue(data["ok"])
        self.assertEqual(data["version"], "2.0.0")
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
        self.assertEqual(len(b["result"]["tools"]), 10)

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
            self.assertTrue(os.path.isdir(f"{fake_home}/pocket-mcp-workspace"))
            tf = f"{fake_home}/.config/pocket-mcp-g/token"
            self.assertEqual(stat.S_IMODE(os.stat(tf).st_mode), 0o600)

            # With ~/storage/shared -> Documents/pocket-mcp (not DCIM)
            os.makedirs(f"{fake_home}/storage/shared")
            r2 = subprocess.run(["bash", str(INSTALLER), "--no-start"], env=env, capture_output=True, text=True)
            self.assertEqual(r2.returncode, 0, r2.stderr)
            self.assertIn("storage/shared/Documents/pocket-mcp", r2.stdout)
            self.assertNotIn("DCIM", r2.stdout)


if __name__ == "__main__":
    unittest.main()
