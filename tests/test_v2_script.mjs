import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SCRIPT_PATH = path.resolve(process.cwd(), 'pocket-mcp-g.user.js');
const SRC = fs.readFileSync(SCRIPT_PATH, 'utf8');

function loadExports() {
  const prev = globalThis.__POCKET_MCP_EXPORT__;
  globalThis.__POCKET_MCP_EXPORT__ = true;
  try {
    vm.runInThisContext(SRC, { filename: 'pocket-mcp-g.user.js' });
    return globalThis.__POCKET_MCP_V2__;
  } finally {
    if (prev === undefined) delete globalThis.__POCKET_MCP_EXPORT__;
    else globalThis.__POCKET_MCP_EXPORT__ = prev;
  }
}

const api = loadExports();

function makeMockDir(name = 'root', initial = {}) {
  const map = new Map();
  const makeErr = (n, msg) => Object.assign(new Error(msg), { name: n });

  const makeFile = (fname, content = '') => {
    let data = String(content);
    let mtime = Date.now();
    return {
      kind: 'file',
      name: fname,
      async getFile() {
        return {
          name: fname,
          size: Buffer.byteLength(data, 'utf8'),
          lastModified: mtime,
          async text() { return data; },
        };
      },
      async createWritable() {
        let buf = '';
        return {
          async write(chunk) { buf += String(chunk); },
          async close() { data = buf; mtime = Date.now(); },
        };
      },
    };
  };

  const dir = {
    kind: 'directory',
    name,
    async getDirectoryHandle(seg, opts = {}) {
      const cur = map.get(seg);
      if (cur) {
        if (cur.kind !== 'directory') throw makeErr('TypeMismatchError', `${seg} is file`);
        return cur;
      }
      if (!opts.create) throw makeErr('NotFoundError', `dir not found: ${seg}`);
      const sub = makeMockDir(seg);
      map.set(seg, sub);
      return sub;
    },
    async getFileHandle(seg, opts = {}) {
      const cur = map.get(seg);
      if (cur) {
        if (cur.kind !== 'file') throw makeErr('TypeMismatchError', `${seg} is dir`);
        return cur;
      }
      if (!opts.create) throw makeErr('NotFoundError', `file not found: ${seg}`);
      const fh = makeFile(seg, '');
      map.set(seg, fh);
      return fh;
    },
    async removeEntry(seg) {
      if (!map.has(seg)) throw makeErr('NotFoundError', `entry not found: ${seg}`);
      map.delete(seg);
    },
    async *entries() {
      for (const [k, v] of map.entries()) yield [k, v];
    },
  };

  for (const [k, v] of Object.entries(initial)) {
    map.set(k, typeof v === 'string' ? makeFile(k, v) : makeMockDir(k, v));
  }
  return dir;
}

test('contract: file size <= 28672 B, MIT header, protocol 2025-11-25, no bare innerHTML', () => {
  const bytes = Buffer.byteLength(SRC, 'utf8');
  assert.ok(bytes <= 28672, `Expected <= 28672 B, got ${bytes} B`);
  assert.equal(api.PROTOCOL, '2025-11-25');
  assert.match(SRC, /@name\s+PocketMCP-G v2/);
  assert.match(SRC, /@version\s+2\.0\.0/);
  assert.match(SRC, /@license\s+MIT/);
  assert.match(SRC, /@match\s+https:\/\/gemini\.google\.com\/\*/);
  assert.match(SRC, /@match\s+https:\/\/aistudio\.google\.com\/\*/);
  assert.match(SRC, /@grant\s+GM_xmlhttpRequest/);
  assert.match(SRC, /@grant\s+GM_getValue/);
  assert.match(SRC, /@grant\s+GM_setValue/);
  assert.match(SRC, /@connect\s+127\.0\.0\.1/);
  assert.match(SRC, /@connect\s+localhost/);
  assert.match(SRC, /@run-at\s+document-idle/);
  assert.match(SRC, /@noframes/);
  const innerMatches = SRC.match(/\.innerHTML\s*=/g) || [];
  assert.equal(innerMatches.length, 1, `Expected 1 .innerHTML = inside setHtml, found ${innerMatches.length}`);
});

test('TOOL_DEF: exact 10 snake_case tools and tiers', () => {
  const names = Object.keys(api.TOOL_DEF).sort();
  assert.deepEqual(names, [
    'fs_delete', 'fs_list', 'fs_mkdir', 'fs_patch', 'fs_read',
    'fs_search', 'fs_stat', 'fs_write', 'phone_info', 'shell_run',
  ]);
  for (const n of names) {
    assert.match(n, /^[a-z]+_[a-z]+$/);
    for (const p of Object.keys(api.TOOL_DEF[n].params)) {
      assert.match(p, /^[a-z]+(_[a-z]+)*$/);
    }
  }
  assert.equal(api.classifyTool('fs_delete'), 'destructive');
  assert.equal(api.classifyTool('shell_run'), 'destructive');
  assert.equal(api.classifyTool('fs_write'), 'write');
  assert.equal(api.classifyTool('fs_read'), 'readOnly');
  assert.equal(api.classifyTool('nonexistent'), 'destructive');
});

test('validateArgs: strict types, rejects "false" bool, bool-as-int, NaN, camelCase params', () => {
  assert.equal(api.validateArgs('fs_list', {}).ok, true);
  assert.equal(api.validateArgs('fs_search', { query: 'hi', case_sensitive: true }).ok, true);
  assert.equal(api.validateArgs('fs_write', { path: 'a.txt', content: '' }).ok, true);
  assert.equal(api.validateArgs('fs_patch', { path: 'a.txt', old_text: 'x', new_text: '' }).ok, true);

  const b1 = api.validateArgs('fs_search', { query: 'x', case_sensitive: 'false' });
  assert.equal(b1.ok, false);
  assert.match(b1.error, /^ERR bad_args\(fs_search\):.*bool.*Expected:/);

  for (const bad of [true, false, NaN, 1.5, '10']) {
    const r = api.validateArgs('fs_read', { path: 'a.txt', start_line: bad });
    assert.equal(r.ok, false, `Should reject ${String(bad)}`);
    assert.match(r.error, /^ERR bad_args\(fs_read\):.*int.*Expected:/);
  }

  const c1 = api.validateArgs('fs_patch', { path: 'a.txt', oldText: 'a', new_text: 'b' });
  assert.equal(c1.ok, false);
  assert.match(c1.error, /unknown param 'oldText'.*Expected: fs_patch\(/);

  const c2 = api.validateArgs('fs_read', { path: 'a.txt', startLine: 1 });
  assert.equal(c2.ok, false);
  assert.match(c2.error, /unknown param 'startLine'/);

  const c3 = api.validateArgs('fs_delete', { path: 'dir', recursive: true });
  assert.equal(c3.ok, false);
  assert.match(c3.error, /unknown param 'recursive'/);

  const m1 = api.validateArgs('fs_stat', {});
  assert.equal(m1.ok, false);
  assert.match(m1.error, /missing 'path'/);

  const r2 = api.validateArgs('fs_read', { path: 'a.txt', start_line: 10, end_line: 5 });
  assert.equal(r2.ok, false);
  assert.match(r2.error, /end_line < start_line/);
});

test('buildPrompt & buildRemind: A/B/C byte budgets and zero self-trigger', () => {
  const pA = api.buildPrompt('browser', 'A');
  const pB = api.buildPrompt('browser', 'B');
  const pC = api.buildPrompt('browser', 'C');
  const pCt = api.buildPrompt('termux', 'C');
  const rem = api.buildRemind();

  const bA = Buffer.byteLength(pA, 'utf8');
  const bB = Buffer.byteLength(pB, 'utf8');
  const bC = Buffer.byteLength(pC, 'utf8');
  const bCt = Buffer.byteLength(pCt, 'utf8');
  const bR = Buffer.byteLength(rem, 'utf8');

  assert.ok(bA >= 550 && bA <= 850, `A expected ~700 B, got ${bA}`);
  assert.ok(bB <= 340, `B expected <= 340 B, got ${bB}: ${pB}`);
  assert.ok(bC <= 185, `C(browser) expected <= 185 B, got ${bC}: ${pC}`);
  assert.ok(bCt <= 185, `C(termux) expected <= 185 B, got ${bCt}: ${pCt}`);
  assert.ok(bR <= 115, `remind expected <= 115 B, got ${bR}: ${rem}`);

  assert.match(pB, /<pocket_mcp_call>/);
  assert.match(pB, /example_1/);
  assert.match(pB, /Wait <pocket_mcp_result>\./);
  for (const t of ['fs_list', 'fs_read', 'fs_search', 'fs_stat', 'fs_write', 'fs_patch', 'fs_mkdir', 'fs_delete']) {
    assert.ok(pB.includes(t), `B missing ${t}`);
    assert.ok(pC.includes(t), `C missing ${t}`);
  }
  assert.ok(!pB.includes('shell_run'));
  assert.ok(api.buildPrompt('termux', 'B').includes('shell_run'));
  assert.ok(api.buildPrompt('browser', 'B', 'Reply in Chinese.').endsWith('Reply in Chinese.'));

  for (const txt of [pA, pB, pC, pCt, rem]) {
    assert.deepEqual(api.parseToolCalls(txt), []);
  }
});

test('shouldAutoRun: destructive never auto-runs under any cfg', () => {
  const aggressive = { readOnly: false, autoRead: true, autoWrite: true, autoAll: true, autoDestructive: true };
  assert.equal(api.shouldAutoRun('fs_delete', aggressive), false);
  assert.equal(api.shouldAutoRun('shell_run', aggressive), false);
  assert.equal(api.shouldAutoRun('unknown_tool', aggressive), false);
  assert.equal(api.shouldAutoRun('fs_write', aggressive), false);
  assert.equal(api.shouldAutoRun('fs_patch', aggressive), false);
  assert.equal(api.shouldAutoRun('fs_read', aggressive), true);
  assert.equal(api.shouldAutoRun('fs_read', { autoRead: false }), false);
  assert.equal(api.shouldAutoRun('fs_list', { readOnly: true, autoRead: true }), true);
});

test('normalizeRelPath: cleans valid paths and rejects traversal/absolute/null', () => {
  assert.equal(api.normalizeRelPath(''), '');
  assert.equal(api.normalizeRelPath('./notes//todo.md'), 'notes/todo.md');
  assert.equal(api.normalizeRelPath('a\\b\\c.txt'), 'a/b/c.txt');
  assert.throws(() => api.normalizeRelPath('../secret'));
  assert.throws(() => api.normalizeRelPath('a/../../b'));
  assert.throws(() => api.normalizeRelPath('/etc/passwd'));
  assert.throws(() => api.normalizeRelPath('C:\\Windows'));
  assert.throws(() => api.normalizeRelPath('a\0b'));
});

test('BrowserFS: 8 tools CRUD, depth, start_line/end_line, create_dirs:false, replace_all, non-empty delete', async () => {
  const root = makeMockDir('PhoneDocs', {
    'hello.txt': 'line1\nline2\nfoo bar\nfoo baz\nline5',
    sub: {
      'deep.md': 'Hello Deep',
      nested: { 'x.txt': 'inside' },
    },
  });
  const bfs = api.createBrowserFs(() => root);

  const l1 = await bfs.call('fs_list', { depth: 1 });
  assert.equal(l1.status, 'ok');
  assert.match(l1.output, /\[dir\] sub\//);
  assert.match(l1.output, /\[file\] hello\.txt/);
  assert.doesNotMatch(l1.output, /deep\.md/);

  const l3 = await bfs.call('fs_list', { depth: 3 });
  assert.match(l3.output, /sub\/nested\/x\.txt/);

  const rd = await bfs.call('fs_read', { path: 'hello.txt', start_line: 2, end_line: 4 });
  assert.equal(rd.status, 'ok');
  assert.match(rd.output, /2: line2\n3: foo bar\n4: foo baz/);

  const rdBad = await bfs.call('fs_read', { path: 'hello.txt', start_line: 5, end_line: 2 });
  assert.equal(rdBad.status, 'error');
  assert.match(rdBad.output, /end_line < start_line/);

  const s1 = await bfs.call('fs_search', { query: 'hello' });
  assert.equal(s1.status, 'ok');
  assert.match(s1.output, /sub\/deep\.md:1: Hello Deep/);
  const s2 = await bfs.call('fs_search', { query: 'hello', case_sensitive: true });
  assert.equal(s2.output, '(no matches)');

  const st = await bfs.call('fs_stat', { path: 'hello.txt' });
  assert.equal(st.status, 'ok');
  assert.equal(JSON.parse(st.output).kind, 'file');

  const wFail = await bfs.call('fs_write', { path: 'missing/a.txt', content: 'x', create_dirs: false });
  assert.equal(wFail.status, 'error');

  const wOk = await bfs.call('fs_write', { path: 'notes/new.txt', content: 'alpha' });
  assert.equal(wOk.status, 'ok');

  const pAmb = await bfs.call('fs_patch', { path: 'hello.txt', old_text: 'foo', new_text: 'qux' });
  assert.equal(pAmb.status, 'error');
  assert.match(pAmb.output, /matched 2 times/);

  const pAll = await bfs.call('fs_patch', { path: 'hello.txt', old_text: 'foo', new_text: '$$qux', replace_all: true });
  assert.equal(pAll.status, 'ok');
  const rdAfter = await bfs.call('fs_read', { path: 'hello.txt', start_line: 3, end_line: 4 });
  assert.match(rdAfter.output, /\$\$qux bar\n4: \$\$qux baz/);

  const mk = await bfs.call('fs_mkdir', { path: 'empty_dir' });
  assert.equal(mk.status, 'ok');

  const dFail = await bfs.call('fs_delete', { path: 'sub' });
  assert.equal(dFail.status, 'error');
  assert.match(dFail.output, /not empty/);

  assert.equal((await bfs.call('fs_delete', { path: 'empty_dir' })).status, 'ok');
  assert.equal((await bfs.call('fs_delete', { path: 'notes/new.txt' })).status, 'ok');

  const tOnly = await bfs.call('shell_run', { command: 'ls' });
  assert.equal(tOnly.status, 'error');
  assert.match(tOnly.output, /termux_only/);

  const bfsRo = api.createBrowserFs(() => root, { readOnly: true });
  assert.equal((await bfsRo.call('fs_write', { path: 'x.txt', content: '1' })).status, 'error');
});

test('Termux client: strips /mcp, no Auth on /health, dynamic timeout for shell_run', async () => {
  const seenReqs = [];
  const mockReq = async (opts) => {
    seenReqs.push(opts);
    if (opts.url.endsWith('/health')) {
      return { status: 200, text: JSON.stringify({ status: 'ok' }), headers: '' };
    }
    const payload = JSON.parse(opts.body);
    if (payload.method === 'initialize') {
      return {
        status: 200,
        text: JSON.stringify({ jsonrpc: '2.0', id: payload.id, result: { protocolVersion: '2025-11-25' } }),
        headers: 'Mcp-Session-Id: sess-42',
      };
    }
    if (payload.method === 'notifications/initialized') {
      return { status: 202, text: '', headers: '' };
    }
    return {
      status: 200,
      text: `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: payload.id, result: { content: [{ type: 'text', text: 'uid=1000' }] } })}\n`,
      headers: '',
    };
  };

  const tmx = api.createTermux(() => ({ termuxUrl: 'http://127.0.0.1:3847/mcp/', token: 'secret-tok' }), mockReq);
  assert.equal(tmx.normalizeBase('http://127.0.0.1:3847/mcp/'), 'http://127.0.0.1:3847');
  assert.equal(tmx.normalizeBase('http://localhost:3847/MCP'), 'http://localhost:3847');

  const h = await tmx.health();
  assert.equal(h.status, 'ok');
  assert.equal(seenReqs[0].url, 'http://127.0.0.1:3847/health');
  assert.equal('Authorization' in seenReqs[0].headers, false);

  assert.equal(tmx.calcTimeout('shell_run', {}), 45000);
  assert.equal(tmx.calcTimeout('shell_run', { timeout_sec: 10 }), 25000);
  assert.equal(tmx.calcTimeout('shell_run', { timeout_sec: 999 }), 135000);
  assert.equal(tmx.calcTimeout('fs_list', {}), 30000);

  const res = await tmx.call('shell_run', { command: 'id', timeout_sec: 12 });
  assert.equal(res.status, 'ok');
  assert.equal(res.output, 'uid=1000');
  const callReq = seenReqs[seenReqs.length - 1];
  assert.equal(callReq.url, 'http://127.0.0.1:3847/mcp');
  assert.equal(callReq.timeout, 27000);
  assert.equal(callReq.headers.Authorization, 'Bearer secret-tok');
  assert.equal(callReq.headers['Mcp-Session-Id'], 'sess-42');
  assert.equal(callReq.headers['MCP-Protocol-Version'], '2025-11-25');
});

test('parseToolCalls: ignores example_*, deduplicates, reports bad JSON parseError', () => {
  const seen = new Set();
  const sample = [
    '<pocket_mcp_call>{"id":"example_1","tool":"fs_list","args":{}}</pocket_mcp_call>',
    '<pocket_mcp_call>{"id":"EXAMPLE_demo","tool":"fs_stat","args":{"path":"a"}}</pocket_mcp_call>',
    '<pocket_mcp_call>{"id":"c1","tool":"fs_list","args":{"depth":1}}</pocket_mcp_call>',
    '<pocket_mcp_call>{"id":"c1","tool":"fs_list","args":{"depth":2}}</pocket_mcp_call>',
    '<pocket_mcp_call>{not valid json</pocket_mcp_call>',
  ].join('\n');

  const first = api.parseToolCalls(sample, seen);
  assert.equal(first.length, 2);
  assert.equal(first[0].id, 'c1');
  assert.deepEqual(first[0].args, { depth: 1 });
  assert.ok(first[1].parseError);

  assert.deepEqual(api.parseToolCalls(sample, seen), []);
});

test('formatToolResults: converges status to ok|error and escapes attributes', () => {
  const out = api.formatToolResults([
    { id: 'c1', tool: 'fs_list', status: 'ok', output: 'done' },
    { id: 'c"2<x>', tool: 'fs_read&>', status: 'denied', output: 'Denied by user.' },
  ]);
  assert.match(out, /<pocket_mcp_result id="c1" tool="fs_list" status="ok">\ndone\n<\/pocket_mcp_result>/);
  assert.match(out, /<pocket_mcp_result id="c&quot;2&lt;x&gt;" tool="fs_read&amp;&gt;" status="error">\nDenied by user\.\n<\/pocket_mcp_result>/);
});
