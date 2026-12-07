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
    return { v2: globalThis.__POCKET_MCP_V2__, v3: globalThis.__POCKET_MCP_V3__ };
  } finally {
    if (prev === undefined) delete globalThis.__POCKET_MCP_EXPORT__;
    else globalThis.__POCKET_MCP_EXPORT__ = prev;
  }
}

const { v2: api, v3: apiV3 } = loadExports();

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

test('contract: file size <= 49152 B, MIT v3.0.0 header, protocol 2025-11-25, CSP & Trusted Types clean', () => {
  const bytes = Buffer.byteLength(SRC, 'utf8');
  assert.ok(bytes <= 49152, `Expected <= 49152 B, got ${bytes} B`);
  assert.equal(api.PROTOCOL, '2025-11-25');
  assert.strictEqual(api, apiV3, '__POCKET_MCP_V2__ and __POCKET_MCP_V3__ must reference same object');

  assert.match(SRC, /@name\s+PocketMCP-G\r?\n/);
  assert.match(SRC, /@version\s+3\.0\.0/);
  assert.match(SRC, /@license\s+MIT/);
  assert.doesNotMatch(SRC, /\bGPL\b/i);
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
  assert.doesNotMatch(SRC, /\.outerHTML\s*=/);
  assert.doesNotMatch(SRC, /insertAdjacentHTML/);
  assert.doesNotMatch(SRC, /document\.write\s*\(/);
  assert.doesNotMatch(SRC, /\beval\s*\(/);
  assert.doesNotMatch(SRC, /new\s+Function\s*\(/);
  assert.doesNotMatch(SRC, /<\/script>/i);
  assert.match(SRC, /trustedTypes\?\.createPolicy\('pocket-mcp-g'/);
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
  assert.equal(api.classifyTool('fs_patch'), 'write');
  assert.equal(api.classifyTool('fs_mkdir'), 'write');
  assert.equal(api.classifyTool('fs_read'), 'readOnly');
  assert.equal(api.classifyTool('phone_info'), 'readOnly');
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

  assert.ok(bA >= 550 && bA <= 850, `A expected ~596 B, got ${bA}`);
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

test('shouldAutoRun: destructive never auto-runs under any cfg or preset', () => {
  const aggressive = { readOnly: false, autoRead: true, autoWrite: true, autoAll: true, autoDestructive: true };
  assert.equal(api.shouldAutoRun('fs_delete', aggressive), false);
  assert.equal(api.shouldAutoRun('shell_run', aggressive), false);
  assert.equal(api.shouldAutoRun('unknown_tool', aggressive), false);
  assert.equal(api.shouldAutoRun('fs_write', aggressive), false);
  assert.equal(api.shouldAutoRun('fs_patch', aggressive), false);
  assert.equal(api.shouldAutoRun('fs_mkdir', aggressive), false);
  assert.equal(api.shouldAutoRun('fs_read', aggressive), true);
  assert.equal(api.shouldAutoRun('fs_read', { autoRead: false }), false);
  assert.equal(api.shouldAutoRun('fs_list', { readOnly: true, autoRead: true }), true);

  for (const preset of ['readonly', 'standard', 'manual']) {
    const c = api.applyPermPreset(aggressive, preset);
    assert.equal(api.shouldAutoRun('fs_delete', c), false, `fs_delete must never auto-run in ${preset}`);
    assert.equal(api.shouldAutoRun('shell_run', c), false, `shell_run must never auto-run in ${preset}`);
    assert.equal(api.shouldAutoRun('fs_write', c), false, `fs_write must never auto-run in ${preset}`);
  }
});

test('PERM_PRESETS & applyPermPreset: 3 tiers without mutating input', () => {
  assert.deepEqual(Object.keys(api.PERM_PRESETS).sort(), ['manual', 'readonly', 'standard']);

  const orig = { mode: 'browser', readOnly: false, autoRead: true, custom: 'hi' };
  const ro = api.applyPermPreset(orig, 'readonly');
  assert.equal(ro.readOnly, true);
  assert.equal(ro.autoRead, true);
  assert.equal(ro.custom, 'hi');
  assert.equal(orig.readOnly, false, 'input cfg must not be mutated');

  const std = api.applyPermPreset(ro, 'standard');
  assert.equal(std.readOnly, false);
  assert.equal(std.autoRead, true);

  const man = api.applyPermPreset(std, 'manual');
  assert.equal(man.readOnly, false);
  assert.equal(man.autoRead, false);
  assert.equal(api.shouldAutoRun('fs_read', man), false);
  assert.equal(api.shouldAutoRun('fs_read', std), true);
  assert.equal(api.shouldAutoRun('fs_read', ro), true);

  const fb = api.applyPermPreset(man, 'unknown_tier');
  assert.equal(fb.readOnly, false);
  assert.equal(fb.autoRead, true);
});

test('renderSafeMd: renders markdown cleanly and neutralizes XSS / javascript: URLs', () => {
  const md = [
    '# Title',
    '## Sub',
    '### Small',
    'Hello **world** with `inline <tag>` and **not `broken`**.',
    '- item 1',
    '- item 2',
    '1. first',
    '2. second',
    '```js',
    'const x = "<script>alert(1)</scr" + "ipt>";',
    '```',
    '[ok](https://example.com/a?b=1&c=2)',
    '[xss](javascript:alert(1))',
    '[data](data:text/html,<svg/onload=alert(1)>)',
    '<img src=x onerror=alert(1)>',
    '<svg onload="alert(2)"></svg>',
  ].join('\n');

  const html = api.renderSafeMd(md);
  assert.match(html, /<h1 class="md-h md-h1">Title<\/h1>/);
  assert.match(html, /<h2 class="md-h md-h2">Sub<\/h2>/);
  assert.match(html, /<h3 class="md-h md-h3">Small<\/h3>/);
  assert.match(html, /<strong>world<\/strong>/);
  assert.match(html, /<code>inline &lt;tag&gt;<\/code>/);
  assert.match(html, /<ul><li>item 1<\/li><li>item 2<\/li><\/ul>/);
  assert.match(html, /<ol><li>first<\/li><li>second<\/li><\/ol>/);
  assert.match(html, /<div class="md-cb">[\s\S]*<span>js<\/span>[\s\S]*<pre><code>/);
  assert.match(html, /<a href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">ok<\/a>/);

  // Strict XSS assertions: no raw dangerous tags, handlers, or javascript:/data: hrefs
  assert.doesNotMatch(html, /<img\b/i);
  assert.doesNotMatch(html, /<svg\b/i);
  assert.doesNotMatch(html, /<script\b/i);
  assert.doesNotMatch(html, /href\s*=\s*"javascript:/i);
  assert.doesNotMatch(html, /href\s*=\s*"data:/i);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('&lt;svg onload=&quot;alert(2)&quot;&gt;'));
  assert.equal(api.renderSafeMd(''), '');
});

test('splitBubbleSegments: splits text, call, and result tags in order', () => {
  const sample = [
    '让我先看看目录：',
    '<pocket_mcp_call>{"id":"c1","tool":"fs_list","args":{"depth":1}}</pocket_mcp_call>',
    '再检查一个坏调用：',
    '<pocket_mcp_call>{broken</pocket_mcp_call>',
    '<pocket_mcp_result id="c1" tool="fs_list" status="ok">\n[file] a.txt (12 B)\n</pocket_mcp_result>',
    '<pocket_mcp_result status="error" tool="fs_delete" id="c&quot;2">\nDenied by user.\n</pocket_mcp_result>',
    '整理完成！',
  ].join('\n');

  const segs = api.splitBubbleSegments(sample);
  assert.equal(segs.length, 7);
  assert.deepEqual(segs[0], { type: 'text', content: '让我先看看目录：' });
  assert.equal(segs[1].type, 'call');
  assert.equal(segs[1].id, 'c1');
  assert.equal(segs[1].tool, 'fs_list');
  assert.deepEqual(segs[1].args, { depth: 1 });
  assert.deepEqual(segs[2], { type: 'text', content: '再检查一个坏调用：' });
  assert.equal(segs[3].type, 'call');
  assert.ok(segs[3].parseError);
  assert.equal(segs[4].type, 'result');
  assert.equal(segs[4].id, 'c1');
  assert.equal(segs[4].status, 'ok');
  assert.equal(segs[4].content, '[file] a.txt (12 B)');
  assert.equal(segs[5].type, 'result');
  assert.equal(segs[5].id, 'c"2');
  assert.equal(segs[5].tool, 'fs_delete');
  assert.equal(segs[5].status, 'error');
  assert.equal(segs[5].content, 'Denied by user.');
  assert.deepEqual(segs[6], { type: 'text', content: '整理完成！' });

  assert.deepEqual(api.splitBubbleSegments('plain text'), [{ type: 'text', content: 'plain text' }]);
  assert.deepEqual(api.splitBubbleSegments('   '), []);
});

test('formatInlineAttachments: formats text attachments with readable sizes & safe fences', () => {
  assert.equal(api.formatInlineAttachments([]), '');
  const out = api.formatInlineAttachments([
    { name: 'todo.md', size: 12, content: '- buy milk' },
    { name: 'doc.md', content: 'has ```code``` inside' },
  ]);
  assert.ok(out.includes('[Attached file: todo.md (12 B)]\n```\n- buy milk\n```'));
  assert.ok(out.includes('[Attached file: doc.md (21 B)]\n````\nhas ```code``` inside\n````'));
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

test('Termux client regression: stateless server without Mcp-Session-Id initializes only once until reset or 400/404', async () => {
  let initCount = 0;
  let failNextCall = false;
  const mockReq = async (opts) => {
    const payload = JSON.parse(opts.body);
    if (payload.method === 'initialize') {
      initCount++;
      return {
        status: 200,
        text: JSON.stringify({ jsonrpc: '2.0', id: payload.id, result: { protocolVersion: '2025-11-25' } }),
        headers: '', // stateless server omits Mcp-Session-Id
      };
    }
    if (payload.method === 'notifications/initialized') {
      return { status: 202, text: '', headers: '' };
    }
    if (failNextCall) {
      failNextCall = false;
      return { status: 404, text: 'session expired', headers: '' };
    }
    return {
      status: 200,
      text: JSON.stringify({ jsonrpc: '2.0', id: payload.id, result: { content: [{ type: 'text', text: 'ok' }] } }),
      headers: '',
    };
  };

  const tmx = api.createTermux(() => ({ termuxUrl: 'http://127.0.0.1:3847' }), mockReq);
  assert.equal((await tmx.call('fs_list', {})).status, 'ok');
  assert.equal((await tmx.call('phone_info', {})).status, 'ok');
  assert.equal((await tmx.call('fs_stat', { path: '.' })).status, 'ok');
  assert.equal(initCount, 1, `Expected single initialize on stateless server, got ${initCount}`);

  // 404 triggers single re-init
  failNextCall = true;
  assert.equal((await tmx.call('phone_info', {})).status, 'ok');
  assert.equal(initCount, 2, `Expected re-initialize after 404, got ${initCount}`);

  // Subsequent call does not re-init
  assert.equal((await tmx.call('phone_info', {})).status, 'ok');
  assert.equal(initCount, 2);

  // Explicit reset triggers re-init on next call
  tmx.reset();
  assert.equal((await tmx.call('phone_info', {})).status, 'ok');
  assert.equal(initCount, 3);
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

test('static & mock-DOM startup: zero self-recursive helpers, mounts boxed shadowRoot & opens #app cleanly', async () => {
  // Static guard against accidental self-recursive arrow/function helper degradation
  const parenRec = SRC.match(/(\b[A-Za-z_$][\w$]*)\s*=\s*\([^)]*\)\s*=>\s*\1\(/g) || [];
  const bareRec = SRC.match(/(\b[A-Za-z_$][\w$]*)\s*=\s*[A-Za-z_$][\w$]*\s*=>\s*\1\(/g) || [];
  const fnRec = SRC.match(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{\s*(?:return\s+)?\1\(/g) || [];
  assert.deepEqual(parenRec, [], `Found self-recursive arrow helper(s): ${parenRec.join(', ')}`);
  assert.deepEqual(bareRec, [], `Found self-recursive unary arrow helper(s): ${bareRec.join(', ')}`);
  assert.deepEqual(fnRec, [], `Found self-recursive function helper(s): ${fnRec.join(', ')}`);

  // Minimal non-export mock DOM verifying full script bootstrap without RangeError
  const makeClassList = (el) => {
    const set = () => new Set(String(el._cls || '').split(/\s+/).filter(Boolean));
    const save = (s) => { el._cls = [...s].join(' '); };
    return {
      add(...cs) { const s = set(); cs.forEach((c) => c && s.add(c)); save(s); },
      remove(...cs) { const s = set(); cs.forEach((c) => s.delete(c)); save(s); },
      toggle(c, force) {
        const s = set();
        const next = force === undefined ? !s.has(c) : Boolean(force);
        if (next) s.add(c); else s.delete(c);
        save(s);
        return next;
      },
      contains(c) { return set().has(c); },
    };
  };

  const makeEl = (tag = 'div', byId = new Map()) => {
    const attrs = new Map();
    const listeners = new Map();
    let htmlVal = '';
    let textVal = '';
    const el = {
      tagName: String(tag).toUpperCase(),
      _cls: '',
      children: [],
      parentElement: null,
      style: {},
      dataset: {},
      value: '',
      disabled: false,
      offsetParent: {},
      offsetWidth: 48,
      offsetHeight: 44,
      clientWidth: 390,
      clientHeight: 844,
      scrollHeight: 400,
      scrollTop: 0,
      shadowRoot: null,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); if (v) byId.set(String(v), el); },
      get className() { return el._cls; },
      set className(v) { el._cls = String(v || ''); },
      get textContent() { return textVal; },
      set textContent(v) { textVal = String(v ?? ''); },
      get innerText() { return textVal; },
      get innerHTML() { return htmlVal; },
      set innerHTML(v) {
        htmlVal = typeof v === 'object' && v && '__html' in v ? v.__html : String(v ?? '');
        const tagRe = /<([a-z][a-z0-9-]*)\b([^>]*)>/gi;
        for (let m; (m = tagRe.exec(htmlVal));) {
          const idM = m[2].match(/\bid="([^"]+)"/i);
          if (!idM) continue;
          const child = makeEl(m[1], byId);
          child.id = idM[1];
          const clsM = m[2].match(/\bclass="([^"]*)"/i);
          if (clsM) child.className = clsM[1];
          child.parentElement = el;
          byId.set(child.id, child);
        }
      },
      appendChild(c) { c.parentElement = el; el.children.push(c); if (c.id) byId.set(c.id, c); return c; },
      remove() {
        if (!el.parentElement) return;
        const i = el.parentElement.children.indexOf(el);
        if (i >= 0) el.parentElement.children.splice(i, 1);
        el.parentElement = null;
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') byId.set(String(v), el); },
      hasAttribute(k) { return attrs.has(k); },
      addEventListener(ev, fn) { (listeners.get(ev) || listeners.set(ev, []).get(ev)).push(fn); },
      dispatchEvent(ev) { if (!ev.target) ev.target = el; (listeners.get(ev.type) || []).forEach((fn) => fn(ev)); return true; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 40 }; },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (sel.includes('#pmcp-root') && cur.id === 'pmcp-root') return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(sel) {
        if (sel === '#pmcp-root') return el.children.find((c) => c.id === 'pmcp-root') || null;
        return null;
      },
      querySelectorAll() { return []; },
      getElementById(id) { return byId.get(id) || null; },
      attachShadow() {
        const srMap = new Map();
        const sr = makeEl('#shadow-root', srMap);
        sr.mode = 'open';
        sr.getElementById = (id) => srMap.get(id) || null;
        sr.appendChild = (c) => {
          c.parentElement = sr;
          sr.children.push(c);
          // Re-bind newly parsed innerHTML ids inside shadowRoot map
          const origDesc = Object.getOwnPropertyDescriptor(c, 'innerHTML');
          Object.defineProperty(c, 'innerHTML', {
            get: origDesc.get,
            set(v) {
              origDesc.set.call(c, v);
              const str = typeof v === 'object' && v && '__html' in v ? v.__html : String(v ?? '');
              for (const m of str.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)) {
                const idM = m[2].match(/\bid="([^"]+)"/i);
                if (!idM) continue;
                const node = makeEl(m[1], srMap);
                node.id = idM[1];
                const clsM = m[2].match(/\bclass="([^"]*)"/i);
                if (clsM) node.className = clsM[1];
                srMap.set(node.id, node);
              }
            },
          });
          return c;
        };
        el.shadowRoot = sr;
        return sr;
      },
      focus() {},
      click() {},
      matches() { return false; },
    };
    el.classList = makeClassList(el);
    return el;
  };

  const docIds = new Map();
  const mountEl = makeEl('div', docIds);
  const bodyEl = makeEl('body', docIds);
  const docEl = makeEl('html', docIds);
  docEl.appendChild(bodyEl);
  bodyEl.appendChild(mountEl);

  // Add a mock model-response with avatar glyph + message-content to verify Ee() text extraction
  const mockMsgContent = makeEl('message-content', docIds);
  mockMsgContent.textContent = '## Clean Heading';
  const mockModelTurn = makeEl('model-response', docIds);
  mockModelTurn.textContent = '✦\n## Clean Heading';
  mockModelTurn.querySelector = (s) => (s.includes('message-content') ? mockMsgContent : null);

  let policyCreated = false;
  const ctx = vm.createContext({
    console, URL, TextEncoder, TextDecoder, navigator: {},
    innerWidth: 390, innerHeight: 844,
    location: { href: 'https://gemini.google.com/app' },
    Event: class MockEvent { constructor(type, opts = {}) { this.type = type; this.bubbles = !!opts.bubbles; } },
    MutationObserver: class MockMO { observe() {} disconnect() {} },
    HTMLTextAreaElement: { prototype: { value: '' } },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    matchMedia: () => ({ matches: false }),
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    indexedDB: { open: () => ({}) },
    trustedTypes: {
      createPolicy(name, rules) {
        if (name === 'pocket-mcp-g') policyCreated = true;
        return { createHTML: (x) => ({ __html: rules.createHTML(x) }) };
      },
    },
    GM_getValue: (_k, d) => d,
    GM_setValue: () => {},
    document: {
      documentElement: docEl,
      body: bodyEl,
      createElement: (tag) => makeEl(tag, docIds),
      querySelectorAll: (sel) => (sel.includes('model-response') && sel.includes('user-query') ? [mockModelTurn] : []),
      addEventListener: () => {},
    },
    __PMCP_MOUNT__: mountEl,
    __PMCP_AUTO_OPEN__: true,
  });
  ctx.window = ctx;
  ctx.globalThis = ctx;

  assert.doesNotThrow(() => {
    vm.runInContext(SRC, ctx, { filename: 'pocket-mcp-g.user.js' });
  });

  const root = mountEl.children.find((c) => c.id === 'pmcp-root');
  assert.ok(root, '#pmcp-root must be mounted inside __PMCP_MOUNT__');
  assert.equal(root.classList.contains('boxed'), true, '#pmcp-root must carry boxed class');
  assert.ok(root.shadowRoot, '#pmcp-root must attach an open shadowRoot');
  assert.equal(policyCreated, true, 'Trusted Types policy pocket-mcp-g must be created');

  const appEl = root.shadowRoot.getElementById('app');
  assert.ok(appEl, '#app must exist inside shadowRoot');
  assert.equal(appEl.classList.contains('hi'), false, '#app must be visible when __PMCP_AUTO_OPEN__ is true');

  const cinEl = root.shadowRoot.getElementById('cin');
  assert.match(cinEl.innerHTML, /<h2 class="md-h md-h2">Clean Heading<\/h2>/, 'Ee() must strip avatar glyph via message-content');

  // Verify injected <style> CSS expanded cleanly with zero leftover ~ placeholders
  const styleEl = root.shadowRoot.children.find((c) => c.tagName === 'STYLE');
  assert.ok(styleEl && styleEl.textContent.includes(':host(.boxed)'), 'style with :host(.boxed) must exist');
  assert.equal(styleEl.textContent.includes('~'), false, 'CSS token table must expand completely');

  // Verify helper functions U/D/F/I/V/X execute without recursion or rejection on shadowRoot click
  const clickEv = new ctx.Event('click');
  clickEv.target = appEl;
  assert.doesNotThrow(() => {
    root.shadowRoot.dispatchEvent(clickEv);
  });
  await new Promise((r) => setImmediate(r));
});
