import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SCRIPT_PATH = path.resolve(process.cwd(), 'pocket-mcp-g.user.js');
const SRC = fs.readFileSync(SCRIPT_PATH, 'utf8');
const SRC_BUF = fs.readFileSync(SCRIPT_PATH);

function loadExports() {
  const prev = globalThis.__POCKET_MCP_EXPORT__;
  globalThis.__POCKET_MCP_EXPORT__ = true;
  try {
    vm.runInThisContext(SRC, { filename: 'pocket-mcp-g.user.js' });
    return {
      v2: globalThis.__POCKET_MCP_V2__,
      v3: globalThis.__POCKET_MCP_V3__,
      v4: globalThis.__POCKET_MCP_V4__,
      v5: globalThis.__POCKET_MCP_V5__,
    };
  } finally {
    if (prev === undefined) delete globalThis.__POCKET_MCP_EXPORT__;
    else globalThis.__POCKET_MCP_EXPORT__ = prev;
  }
}

const { v2: api, v3: apiV3, v4: apiV4, v5: apiV5 } = loadExports();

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

test('contract: file size <= 43008 B (42 KiB), MIT v5.0.0 header, protocol 2025-11-25, CSP, monochrome & zero raw control bytes', () => {
  const bytes = SRC_BUF.length;
  assert.ok(bytes <= 43008, `Expected <= 43008 B (42 KiB), got ${bytes} B`);
  assert.equal(api.PROTOCOL, '2025-11-25');
  assert.strictEqual(api, apiV3, '__POCKET_MCP_V2__ and __POCKET_MCP_V3__ must reference same object');
  assert.strictEqual(api, apiV4, '__POCKET_MCP_V2__ and __POCKET_MCP_V4__ must reference same object');
  assert.strictEqual(api, apiV5, '__POCKET_MCP_V2__ and __POCKET_MCP_V5__ must reference same object');

  assert.match(SRC, /@name\s+PocketMCP-G\r?\n/);
  assert.match(SRC, /@version\s+5\.0\.0/);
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

  // Storage key & migration
  assert.ok(SRC.includes("'pmcp_v5'"));
  assert.ok(SRC.includes("'pmcp_v4'"));
  assert.ok(SRC.includes("'pmcp_v3'"));
  assert.ok(SRC.includes("'pmcp_v2'"));

  // CSP & Trusted Types
  const innerMatches = SRC.match(/\.innerHTML\s*=/g) || [];
  assert.equal(innerMatches.length, 1, `Expected 1 .innerHTML = inside setHtml, found ${innerMatches.length}`);
  assert.doesNotMatch(SRC, /\.innerHTML\s*\+=/);
  assert.doesNotMatch(SRC, /\.outerHTML\s*=/);
  assert.doesNotMatch(SRC, /insertAdjacentHTML/);
  assert.doesNotMatch(SRC, /document\.write\s*\(/);
  assert.doesNotMatch(SRC, /\beval\s*\(/);
  assert.doesNotMatch(SRC, /new\s+Function\s*\(/);
  assert.doesNotMatch(SRC, /<\/script>/i);
  assert.match(SRC, /function\s+setHtml\s*\(/);
  assert.match(SRC, /trustedTypes\?\.createPolicy\('pocket-mcp-g'/);

  // Zero raw control bytes (< 0x20 except \t, \n, \r)
  const badCtrl = [];
  for (let i = 0; i < SRC_BUF.length; i++) {
    const b = SRC_BUF[i];
    if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) badCtrl.push(`${i}:0x${b.toString(16)}`);
  }
  assert.deepEqual(badCtrl, [], `Found raw control bytes: ${badCtrl.join(', ')}`);

  // Pure monochrome palette (no gradients / blue-purple accents)
  assert.doesNotMatch(SRC, /linear-gradient/i);
  assert.doesNotMatch(SRC, /#(4d6bfe|6b8aff|6366f1)/i);
  for (const token of [
    '--bg:#ffffff', '--side:#f7f7f8', '--card:#f4f4f5', '--text:#09090b', '--muted:#71717a',
    '--ac:#18181b', '--acf:#ffffff', '--bd:#e4e4e7', '--ub:#f4f4f5',
    '--bg:#09090b', '--side:#111113', '--card:#18181b', '--text:#fafafa', '--muted:#a1a1aa',
    '--ac:#fafafa', '--acf:#09090b', '--bd:#27272a', '--ub:#18181b',
  ]) {
    assert.ok(SRC.includes(token), `Missing required palette token: ${token}`);
  }
});

test('TOOL_DEF: exact 12 snake_case tools and tiers (10 base + 2 Phone Use)', () => {
  const names = Object.keys(api.TOOL_DEF).sort();
  assert.deepEqual(names, [
    'fs_delete', 'fs_list', 'fs_mkdir', 'fs_patch', 'fs_read',
    'fs_search', 'fs_stat', 'fs_write', 'phone_info', 'phone_vscreen',
    'phone_vscreen_pair', 'shell_run',
  ]);
  for (const n of names) {
    assert.match(n, /^[a-z]+(_[a-z]+)+$/);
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
  assert.equal(api.classifyTool('phone_vscreen'), 'write');
  assert.equal(api.classifyTool('phone_vscreen_pair'), 'destructive');
  assert.deepEqual(api.TOOL_DEF.phone_vscreen.params, { cmd: 'str', session: 'str?', attach_shot: 'bool?' });
  assert.deepEqual(api.TOOL_DEF.phone_vscreen_pair.params, { code: 'str?', token: 'str?', url: 'str?' });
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

test('buildPrompt & buildRemind: exact A=596 B, B=338 B, C=157 B, remind=101 B and zero self-trigger', () => {
  const pA = api.buildPrompt('browser', 'A');
  const pB = api.buildPrompt('browser', 'B');
  const pC = api.buildPrompt('browser', 'C');
  const pCt = api.buildPrompt('termux', 'C');
  const rem = api.buildRemind();

  assert.equal(Buffer.byteLength(pA, 'utf8'), 596);
  assert.equal(Buffer.byteLength(pB, 'utf8'), 338);
  assert.equal(Buffer.byteLength(pC, 'utf8'), 157);
  assert.ok(Buffer.byteLength(pCt, 'utf8') <= 185);
  assert.equal(Buffer.byteLength(rem, 'utf8'), 101);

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

test('PERM_MODES & applyPermMode: exactly 2 tiers without mutating input', () => {
  assert.deepEqual(Object.keys(api.PERM_MODES).sort(), ['approval', 'auto']);

  const orig = { mode: 'browser', permMode: 'approval', autoRead: false, autoWrite: false, readOnly: false, custom: 'hi' };
  const autoCfg = api.applyPermMode(orig, 'auto');
  assert.equal(autoCfg.permMode, 'auto');
  assert.equal(autoCfg.autoRead, true);
  assert.equal(autoCfg.autoWrite, true);
  assert.equal(autoCfg.readOnly, false);
  assert.equal(autoCfg.custom, 'hi');
  assert.equal(orig.permMode, 'approval', 'input cfg must not be mutated');
  assert.equal(orig.autoRead, false);

  const apprCfg = api.applyPermMode(autoCfg, 'approval');
  assert.equal(apprCfg.permMode, 'approval');
  assert.equal(apprCfg.autoRead, false);
  assert.equal(apprCfg.autoWrite, false);
  assert.equal(apprCfg.readOnly, false);

  // Unknown mode falls back to safe default 'approval'
  const fb = api.applyPermMode(autoCfg, 'unknown_mode');
  assert.equal(fb.permMode, 'approval');
  assert.equal(fb.autoRead, false);
  assert.equal(fb.autoWrite, false);
  assert.equal(fb.readOnly, false);
});

test('shouldAutoRun: auto allows all readOnly + write; fs_delete & shell_run NEVER auto-run', () => {
  const readTools = ['fs_list', 'fs_read', 'fs_search', 'fs_stat', 'phone_info'];
  const writeTools = ['fs_write', 'fs_patch', 'fs_mkdir'];
  const destructiveTools = ['fs_delete', 'shell_run', 'unknown_tool'];

  const appr = api.applyPermMode({}, 'approval');
  for (const t of [...readTools, ...writeTools, ...destructiveTools]) {
    assert.equal(api.shouldAutoRun(t, appr), false, `${t} must NOT auto-run in approval mode`);
  }

  const auto = api.applyPermMode({}, 'auto');
  for (const t of [...readTools, ...writeTools]) {
    assert.equal(api.shouldAutoRun(t, auto), true, `${t} MUST auto-run in auto mode`);
  }
  for (const t of destructiveTools) {
    assert.equal(api.shouldAutoRun(t, auto), false, `${t} must NEVER auto-run in auto mode`);
  }

  const aggressive = {
    permMode: 'auto',
    readOnly: false,
    autoRead: true,
    autoWrite: true,
    autoAll: true,
    autoDestructive: true,
    allowDelete: true,
    allowShell: true,
  };
  assert.equal(api.shouldAutoRun('fs_delete', aggressive), false);
  assert.equal(api.shouldAutoRun('shell_run', aggressive), false);
  assert.equal(api.shouldAutoRun('unknown_tool', aggressive), false);

  // Explicit approval mode overrides stale autoRead/autoWrite flags
  assert.equal(api.shouldAutoRun('fs_read', { permMode: 'approval', autoRead: true, autoWrite: true }), false);
  // Explicit readOnly blocks write auto-run
  assert.equal(api.shouldAutoRun('fs_write', { readOnly: true, autoRead: true, autoWrite: true }), false);
  assert.equal(api.shouldAutoRun('fs_read', { readOnly: true, autoRead: true }), true);
});

test('stripProtocolHeader: strips A/B/C headers and preserves normal messages & real calls', () => {
  for (const mode of ['browser', 'termux']) {
    for (const v of ['A', 'B', 'C']) {
      const hdr = api.buildPrompt(mode, v);
      const r1 = api.stripProtocolHeader(hdr + '\n\nhi');
      assert.deepEqual(r1, { hasProto: true, body: 'hi' }, `Failed for ${mode}/${v}`);
      const r2 = api.stripProtocolHeader(hdr);
      assert.deepEqual(r2, { hasProto: true, body: '' }, `Failed protocol-only for ${mode}/${v}`);
    }
  }

  assert.deepEqual(api.stripProtocolHeader('hi'), { hasProto: false, body: 'hi' });
  const realCall = '<pocket_mcp_call>{"id":"c1","tool":"fs_list","args":{}}</pocket_mcp_call>';
  assert.deepEqual(api.stripProtocolHeader(realCall), { hasProto: false, body: realCall });
  const midExample = 'Please note:\n' + api.buildPrompt('browser', 'C');
  assert.deepEqual(api.stripProtocolHeader(midExample), { hasProto: false, body: midExample });
});

test('groupBubbleSegments: merges consecutive call/result segments into chain groups', () => {
  assert.deepEqual(api.groupBubbleSegments([]), []);
  assert.deepEqual(api.groupBubbleSegments(null), []);

  const sample = [
    '先扫描：',
    '<pocket_mcp_call>{"id":"c1","tool":"fs_list","args":{}}</pocket_mcp_call>',
    '<pocket_mcp_result id="c1" tool="fs_list" status="ok">\na.txt\n</pocket_mcp_result>',
    '<pocket_mcp_call>{"id":"c2","tool":"fs_read","args":{"path":"a.txt"}}</pocket_mcp_call>',
    '再修改：',
    '<pocket_mcp_call>{"id":"c3","tool":"fs_patch","args":{"path":"a.txt","old_text":"x","new_text":"y"}}</pocket_mcp_call>',
    '完成！',
  ].join('\n');

  const segs = api.splitBubbleSegments(sample);
  assert.equal(segs.length, 7);
  const grouped = api.groupBubbleSegments(segs);
  assert.equal(grouped.length, 5);
  assert.deepEqual(grouped[0], { type: 'text', content: '先扫描：' });
  assert.equal(grouped[1].type, 'chain');
  assert.equal(grouped[1].items.length, 3);
  assert.deepEqual(grouped[1].items.map((x) => x.tool), ['fs_list', 'fs_list', 'fs_read']);
  assert.deepEqual(grouped[2], { type: 'text', content: '再修改：' });
  assert.equal(grouped[3].type, 'chain');
  assert.equal(grouped[3].items.length, 1);
  assert.equal(grouped[3].items[0].tool, 'fs_patch');
  assert.deepEqual(grouped[4], { type: 'text', content: '完成！' });
});

test('renderSafeMd: renders markdown, blockquote, italic, protects URLs with **/*/` and neutralizes XSS', () => {
  const md = [
    '# Title',
    '## Sub',
    '### Small',
    '> quoted line 1',
    '> quoted *italic* line 2',
    'Hello **world** and *em* and *a* *b* with `inline <tag>` and **not `broken`**.',
    '- item 1',
    '- item 2',
    '1. first',
    '2. second',
    '```js',
    'const x = "<script>alert(1)</scr" + "ipt>";',
    '```',
    '[ok](https://example.com/a?b=1&c=2)',
    '[tricky](https://example.com/a**b*c`d`e/path?x=1&y=2)',
    '`[code-link](https://example.com/nope)`',
    '[xss](javascript:alert(1))',
    '[data](data:text/html,<svg/onload=alert(1)>)',
    '[quote](https://example.com/a"onclick="alert(1))',
    '<img src=x onerror=alert(1)>',
    '<svg onload="alert(2)"></svg>',
    '> <img src=y onerror=alert(3)>',
  ].join('\n');

  const html = api.renderSafeMd(md);
  assert.match(html, /<h1 class="md-h md-h1">Title<\/h1>/);
  assert.match(html, /<h2 class="md-h md-h2">Sub<\/h2>/);
  assert.match(html, /<h3 class="md-h md-h3">Small<\/h3>/);
  assert.match(html, /<blockquote>quoted line 1<br>quoted <em>italic<\/em> line 2<\/blockquote>/);
  assert.match(html, /<strong>world<\/strong>/);
  assert.match(html, /<em>em<\/em>/);
  assert.match(html, /<em>a<\/em> <em>b<\/em>/);
  assert.match(html, /<code>inline &lt;tag&gt;<\/code>/);
  assert.match(html, /<strong>not <code>broken<\/code><\/strong>/);
  assert.match(html, /<ul><li>item 1<\/li><li>item 2<\/li><\/ul>/);
  assert.match(html, /<ol><li>first<\/li><li>second<\/li><\/ol>/);
  assert.match(html, /<div class="md-cb">[\s\S]*<span>js<\/span>[\s\S]*<button class="cpb" data-cp="1">复制<\/button>[\s\S]*<pre><code>/);
  assert.match(html, /<a href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">ok<\/a>/);
  assert.ok(
    html.includes('<a href="https://example.com/a**b*c`d`e/path?x=1&amp;y=2" target="_blank" rel="noopener noreferrer">tricky</a>'),
    `URL with **/*/\` was corrupted: ${html}`
  );
  assert.ok(html.includes('<code>[code-link](https://example.com/nope)</code>'));

  // No leaked internal placeholder markers
  assert.doesNotMatch(html, /<![bi]\d+!>/);

  // Strict XSS assertions
  assert.doesNotMatch(html, /<img\b/i);
  assert.doesNotMatch(html, /<svg\b/i);
  assert.doesNotMatch(html, /<script\b/i);
  assert.doesNotMatch(html, /href\s*=\s*"javascript:/i);
  assert.doesNotMatch(html, /href\s*=\s*"data:/i);
  assert.doesNotMatch(html, /onclick\s*=\s*"/i);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('&lt;svg onload=&quot;alert(2)&quot;&gt;'));
  assert.ok(html.includes('<blockquote>&lt;img src=y onerror=alert(3)&gt;</blockquote>'));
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

test('Termux client: strips /mcp, no Auth on /health, custom health timeout, dynamic shell_run timeout', async () => {
  const seenReqs = [];
  const mockReq = async (opts) => {
    seenReqs.push(opts);
    if (opts.url.endsWith('/health')) {
      return { status: 200, text: JSON.stringify({ status: 'ok', root_name: 'shared' }), headers: '' };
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

  const h = await tmx.health(1500);
  assert.equal(h.status, 'ok');
  assert.equal(h.root_name, 'shared');
  assert.equal(seenReqs[0].url, 'http://127.0.0.1:3847/health');
  assert.equal(seenReqs[0].timeout, 1500);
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
        headers: '',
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

  failNextCall = true;
  assert.equal((await tmx.call('phone_info', {})).status, 'ok');
  assert.equal(initCount, 2, `Expected re-initialize after 404, got ${initCount}`);

  assert.equal((await tmx.call('phone_info', {})).status, 'ok');
  assert.equal(initCount, 2);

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

test('static & mock-DOM startup: zero self-recursive helpers, mounts boxed shadowRoot, folding, 1-tap perm & upload merge', async () => {
  // Static guard against accidental self-recursive arrow/function helper degradation
  const parenRec = SRC.match(/(\b[A-Za-z_$][\w$]*)\s*=\s*\([^)]*\)\s*=>\s*\1\(/g) || [];
  const bareRec = SRC.match(/(\b[A-Za-z_$][\w$]*)\s*=\s*[A-Za-z_$][\w$]*\s*=>\s*\1\(/g) || [];
  const fnRec = SRC.match(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{\s*(?:return\s+)?\1\(/g) || [];
  assert.deepEqual(parenRec, [], `Found self-recursive arrow helper(s): ${parenRec.join(', ')}`);
  assert.deepEqual(bareRec, [], `Found self-recursive unary arrow helper(s): ${bareRec.join(', ')}`);
  assert.deepEqual(fnRec, [], `Found self-recursive function helper(s): ${fnRec.join(', ')}`);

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
      files: [],
      disabled: false,
      offsetParent: {},
      offsetWidth: 48,
      offsetHeight: 42,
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
          if (sel === 'button' && cur.tagName === 'BUTTON') return cur;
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

  // Mock turns: protocol user bubble, model turn with 3-step tool chain, pure-result user bubble
  const mockUserProto = makeEl('user-query', docIds);
  mockUserProto.textContent = api.buildPrompt('browser', 'B') + '\n\nhi';

  const mockMsgContent = makeEl('message-content', docIds);
  mockMsgContent.textContent = [
    '## Clean Heading',
    '<pocket_mcp_call>{"id":"c1","tool":"fs_list","args":{}}</pocket_mcp_call>',
    '<pocket_mcp_call>{"id":"c2","tool":"fs_read","args":{"path":"a.md"}}</pocket_mcp_call>',
    '<pocket_mcp_call>{"id":"c3","tool":"fs_patch","args":{"path":"a.md","old_text":"1","new_text":"2"}}</pocket_mcp_call>',
  ].join('\n');
  const mockModelTurn = makeEl('model-response', docIds);
  mockModelTurn.textContent = 'G\n' + mockMsgContent.textContent;
  mockModelTurn.querySelector = (s) => (s.includes('message-content') ? mockMsgContent : null);

  const mockUserRes = makeEl('user-query', docIds);
  mockUserRes.textContent = [
    '<pocket_mcp_result id="c1" tool="fs_list" status="ok">\na.md\n</pocket_mcp_result>',
    '<pocket_mcp_result id="c2" tool="fs_read" status="ok">\nhello\n</pocket_mcp_result>',
  ].join('\n');

  const nativeFileInput = makeEl('input', docIds);
  const nativeEditor = makeEl('div', docIds);
  const nativeSendBtn = makeEl('button', docIds);
  nativeSendBtn.disabled = true;
  let sendClicks = 0;
  nativeSendBtn.click = () => { sendClicks++; };

  class MockDataTransfer {
    constructor() {
      const list = [];
      this.files = list;
      this.items = { add(f) { list.push(f); } };
    }
  }

  const timers = [];
  let savedStore = {};
  let policyCreated = false;
  const ctx = vm.createContext({
    console, URL, TextEncoder, TextDecoder, navigator: {},
    innerWidth: 390, innerHeight: 844,
    location: { href: 'https://gemini.google.com/app' },
    Event: class MockEvent { constructor(type, opts = {}) { this.type = type; this.bubbles = !!opts.bubbles; } },
    DataTransfer: MockDataTransfer,
    MutationObserver: class MockMO { observe() {} disconnect() {} },
    HTMLTextAreaElement: { prototype: { value: '' } },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    matchMedia: () => ({ matches: false }),
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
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
    GM_getValue: (k, d) => (k in savedStore ? savedStore[k] : d),
    GM_setValue: (k, v) => { savedStore[k] = v; },
    document: {
      documentElement: docEl,
      body: bodyEl,
      createElement: (tag) => makeEl(tag, docIds),
      querySelectorAll: (sel) => {
        if (sel.includes('model-response') && sel.includes('user-query')) return [mockUserProto, mockModelTurn, mockUserRes];
        if (sel === 'input[type="file"]') return [nativeFileInput];
        if (sel.includes('rich-textarea')) return [nativeEditor];
        if (sel.includes('send-button')) return [nativeSendBtn];
        return [];
      },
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
  assert.equal(appEl.classList.contains('hi'), false, '#app must be visible when __PMCP_AUTO_OPEN__ is true');

  // Verify style expansion
  const styleEl = root.shadowRoot.children.find((c) => c.tagName === 'STYLE');
  assert.ok(styleEl && styleEl.textContent.includes(':host(.boxed)'));
  assert.equal(styleEl.textContent.includes('~'), false, 'CSS token table must expand completely');

  // Verify chat rendering: protocol header stripped, 3-step chain folded, pure-result compact bar
  const cinEl = root.shadowRoot.getElementById('cin');
  assert.match(cinEl.innerHTML, /<span class="ptag">⚡ 协议<\/span><p>hi<\/p>/);
  assert.doesNotMatch(cinEl.innerHTML, /example_1/);
  assert.match(cinEl.innerHTML, /<h2 class="md-h md-h2">Clean Heading<\/h2>/);
  assert.match(cinEl.innerHTML, /工具链 · 3 步 \(fs_list, fs_read, fs_patch\)/);
  assert.match(cinEl.innerHTML, /<div class="msg r">[\s\S]*回传 2 条工具结果/);

  // Verify sidebar project categories & Termux hint
  const sbEl = root.shadowRoot.getElementById('sb');
  assert.match(sbEl.innerHTML, /项目分类/);
  for (const cat of ['全部', '工作', '学习', '个人']) {
    assert.ok(sbEl.innerHTML.includes(cat), `Sidebar missing category ${cat}`);
  }
  assert.ok(sbEl.innerHTML.includes('bash server/install_termux.sh --all-storage'));
  assert.ok(sbEl.innerHTML.includes('读写全自动 · 删除/命令仍强确认'));

  // Verify 1-tap permission toggle capsule (default: 需要审批 -> click -> 无需审批)
  const cpEl = root.shadowRoot.getElementById('cp');
  assert.match(cpEl.innerHTML, /需要审批/);
  const permBtn = makeEl('button', docIds);
  permBtn.dataset.pk = 'p';
  const permEv = new ctx.Event('click');
  permEv.target = permBtn;
  root.shadowRoot.dispatchEvent(permEv);
  await new Promise((r) => setImmediate(r));
  assert.match(cpEl.innerHTML, /无需审批/);
  assert.equal(JSON.parse(savedStore.pmcp_v5).permMode, 'auto');

  // Verify multi-batch native upload merging & removal rebuild
  const fiEl = root.shadowRoot.getElementById('fi');
  await fiEl.onchange({ target: { files: [{ name: 'a.png', size: 100 }] } });
  assert.equal(nativeFileInput.files.length, 1);
  await fiEl.onchange({ target: { files: [{ name: 'b.pdf', size: 200 }] } });
  assert.equal(nativeFileInput.files.length, 2, 'Second upload batch must merge into DataTransfer');
  assert.deepEqual(nativeFileInput.files.map((f) => f.name), ['a.png', 'b.pdf']);

  const rmBtn = makeEl('button', docIds);
  rmBtn.dataset.ra = '1';
  const rmEv = new ctx.Event('click');
  rmEv.target = rmBtn;
  root.shadowRoot.dispatchEvent(rmEv);
  await new Promise((r) => setImmediate(r));
  assert.equal(nativeFileInput.files.length, 1, 'Removing attachment must rebuild DataTransfer');
  assert.equal(nativeFileInput.files[0].name, 'b.pdf');

  // Verify reliable send retry: 60ms disabled -> 240ms enabled retry clicks once
  timers.length = 0;
  const ciEl = root.shadowRoot.getElementById('ci');
  ciEl.value = 'hello retry';
  root.shadowRoot.getElementById('sbtn').onclick();
  const t60 = timers.find((t) => t.ms === 60);
  assert.ok(t60, 'Send must schedule 60ms attempt');
  t60.fn();
  assert.equal(sendClicks, 0, 'Must not click disabled send button at 60ms');
  const t240 = timers.find((t) => t.ms === 240);
  assert.ok(t240, 'Must schedule 240ms retry when send button is disabled at 60ms');
  nativeSendBtn.disabled = false;
  t240.fn();
  assert.equal(sendClicks, 1, '240ms retry must click enabled send button once');
});

test('v5 isSafeVScreenUrl: allows only http loopback 18765..18774 and blocks SSRF/userinfo/schemes', () => {
  for (const good of [
    'http://127.0.0.1:18765',
    'http://127.0.0.1:18767/',
    'http://127.0.0.1:18774/v2/shot/frame_01.jpg',
    'http://localhost:18765',
    'http://localhost:18770/v2/ping',
    'http://LOCALHOST:18774/v2/shot/a-b.png',
  ]) {
    assert.equal(api.isSafeVScreenUrl(good), true, 'Should allow: ' + good);
  }
  for (const bad of [
    '', null, undefined, 18765, {},
    'http://127.0.0.1:18764',
    'http://127.0.0.1:18775',
    'http://127.0.0.1:3847',
    'http://127.0.0.1:80',
    'http://127.0.0.1',
    'http://127.0.0.1:018765',
    'http://127.0.0.1:18765.5',
    'https://127.0.0.1:18765',
    'https://localhost:18765',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/plain,hi',
    'http://user:pass@127.0.0.1:18765',
    'http://user@localhost:18765',
    'http://@127.0.0.1:18765',
    'http://127.0.0.1:18765@evil.com',
    'http://127.0.0.2:18765',
    'http://0.0.0.0:18765',
    'http://[::1]:18765',
    'http://192.168.1.1:18765',
    'http://evil.com:18765',
    'http://localhost.evil.com:18765',
    'http://127.0.0.1:18765\\@evil.com',
    'http://127.0.0.1:18765/v2/shot/a b.jpg',
    'http://127.0.0.1:18765/v2/shot/a\nb.jpg',
  ]) {
    assert.equal(api.isSafeVScreenUrl(bad), false, 'Should reject: ' + String(bad));
  }
});

test('v5 classifyVScreenCmd: classifies readOnly, write, and destructive commands accurately', () => {
  const ro = [
    'status', 'vscreen status', '  VSCREEN   diag --verbose ', 'apps', 'permissions',
    'events', 'tasks', 'guide', 'remembered', 'help', 'look', 'look --full',
    'zoom 10 20 30 40', 'frames', 'act', 'act --help', 'act --json --dry-run',
    'sound', 'sound list', 'sound list --json', 'keep', 'keep list',
    'schedule', 'schedule list', 'note', 'note list', 'note show todo-1',
    'task', 'task 42', 'task status 42',
  ];
  for (const c of ro) assert.equal(api.classifyVScreenCmd(c), 'readOnly', 'Expected readOnly: ' + c);

  const wr = [
    '', null, undefined, 'launch 设置', 'vscreen launch com.android.settings',
    'act "tap 100 200"', 'act tap 1 2', 'collect', 'spots', 'ask "ok?"',
    'teach step1', 'title demo', 'done', 'release', 'handoff out', 'handoff park',
    'handoff unpark', 'stop', 'note hello', 'note save memo', 'sound mute',
    'keep off', 'schedule 09:00', 'task cancel 42',
  ];
  for (const c of wr) assert.equal(api.classifyVScreenCmd(c), 'write', 'Expected write: ' + String(c));

  const ds = [
    'stop --force', 'stop -f', 'vscreen STOP --force', 'stop --quiet -f',
    'handoff in', 'handoff IN', 'vscreen handoff In', 'fix', 'fix perms',
    'elevate', 'elevate system', 'reset', 'revoke', 'revoke all',
  ];
  for (const c of ds) assert.equal(api.classifyVScreenCmd(c), 'destructive', 'Expected destructive: ' + c);
});

test('v5 shouldAutoRun: auto allows safe phone_vscreen, ALWAYS blocks destructive & phone_vscreen_pair', () => {
  const auto = api.applyPermMode({}, 'auto');
  const appr = api.applyPermMode({}, 'approval');

  assert.equal(api.shouldAutoRun('phone_vscreen', auto, { cmd: 'status' }), true);
  assert.equal(api.shouldAutoRun('phone_vscreen', auto, { cmd: 'look' }), true);
  assert.equal(api.shouldAutoRun('phone_vscreen', auto, { cmd: 'launch 设置' }), true);
  assert.equal(api.shouldAutoRun('phone_vscreen', auto), true);

  assert.equal(api.shouldAutoRun('phone_vscreen', appr, { cmd: 'status' }), false);
  assert.equal(api.shouldAutoRun('phone_vscreen', appr, { cmd: 'launch 设置' }), false);
  assert.equal(api.shouldAutoRun('phone_vscreen_pair', appr, { code: 'avc_123' }), false);

  // Permanently blocked in auto mode even with aggressive flags
  const agg = { permMode: 'auto', autoRead: true, autoWrite: true, readOnly: false, autoAll: true, autoDestructive: true };
  assert.equal(api.shouldAutoRun('fs_delete', agg), false);
  assert.equal(api.shouldAutoRun('shell_run', agg), false);
  assert.equal(api.shouldAutoRun('phone_vscreen_pair', agg, { code: 'avc_123' }), false);
  for (const dCmd of ['stop --force', 'stop -f', 'handoff in', 'handoff IN', 'fix', 'elevate system', 'reset', 'revoke']) {
    assert.equal(api.shouldAutoRun('phone_vscreen', agg, { cmd: dCmd }), false, 'Must block: ' + dCmd);
  }

  // Fine-grained autoRead / autoWrite & missing args defaults to write
  assert.equal(api.shouldAutoRun('phone_vscreen', { autoRead: true, autoWrite: false }, { cmd: 'status' }), true);
  assert.equal(api.shouldAutoRun('phone_vscreen', { autoRead: true, autoWrite: false }, { cmd: 'launch 设置' }), false);
  assert.equal(api.shouldAutoRun('phone_vscreen', { autoRead: true, autoWrite: false }), false);
  assert.equal(api.shouldAutoRun('phone_vscreen', { autoRead: false, autoWrite: true }), true);
  assert.equal(api.shouldAutoRun('phone_vscreen', { readOnly: true, autoRead: true, autoWrite: true }, { cmd: 'status' }), true);
  assert.equal(api.shouldAutoRun('phone_vscreen', { readOnly: true, autoRead: true, autoWrite: true }, { cmd: 'launch 设置' }), false);
});

test('v5 buildPrompt & stripProtocolHeader: zero-overhead browser + compact +vscreen variants', () => {
  assert.equal(Buffer.byteLength(api.buildPrompt('browser', 'A'), 'utf8'), 596);
  assert.equal(Buffer.byteLength(api.buildPrompt('browser', 'B'), 'utf8'), 338);
  assert.equal(Buffer.byteLength(api.buildPrompt('browser', 'C'), 'utf8'), 157);
  assert.equal(Buffer.byteLength(api.buildRemind(), 'utf8'), 101);
  assert.equal(api.buildPrompt('browser', 'B').includes('phone_vscreen'), false);

  const bvA = api.buildPrompt('browser+vscreen', 'A');
  const bvB = api.buildPrompt('browser+vscreen', 'B');
  const bvC = api.buildPrompt('browser+vscreen', 'C');
  const tvB = api.buildPrompt('termux+vscreen', 'B');
  const tvC = api.buildPrompt('termux+vscreen', 'C');

  assert.ok(Buffer.byteLength(bvB, 'utf8') <= 480, 'browser+vscreen B must be <= 480 B, got ' + Buffer.byteLength(bvB, 'utf8'));
  assert.ok(Buffer.byteLength(bvC, 'utf8') <= 215, 'browser+vscreen C must be <= 215 B, got ' + Buffer.byteLength(bvC, 'utf8'));
  assert.match(bvA, /VScreen cmds:/);
  assert.match(bvA, /<screen-data>/);
  assert.ok(bvB.includes('phone_vscreen(cmd,session?,attach_shot?)'));
  assert.ok(bvB.includes('phone_vscreen_pair(code?,token?,url?)'));
  assert.ok(bvC.includes('phone_vscreen,phone_vscreen_pair Wait.'));
  assert.ok(tvB.includes('shell_run') && tvB.includes('phone_vscreen'));
  assert.ok(tvC.includes('shell_run') && tvC.includes('phone_vscreen_pair'));

  for (const mode of ['browser', 'termux', 'browser+vscreen', 'termux+vscreen']) {
    for (const v of ['A', 'B', 'C']) {
      const hdr = api.buildPrompt(mode, v);
      assert.deepEqual(api.parseToolCalls(hdr), [], 'Zero self-trigger for ' + mode + '/' + v);
      assert.deepEqual(api.stripProtocolHeader(hdr + '\n\nhello'), { hasProto: true, body: 'hello' }, 'Strip body ' + mode + '/' + v);
      assert.deepEqual(api.stripProtocolHeader(hdr), { hasProto: true, body: '' }, 'Strip header-only ' + mode + '/' + v);
    }
  }
});

test('v5 createVScreen.scan: 18765 fail auto-scans to 18767, anonymous:true, matches token port', async () => {
  const seen = [];
  const cfg = { vsToken: 'avs_u7_secret999' };
  let saved = 0;
  const mockGm = async (req) => {
    seen.push(req);
    assert.equal(req.anonymous, true);
    assert.equal(req.timeout, 500);
    assert.match(req.url, /\?me=u7&n=[a-z0-9]+$/);
    if (req.url.startsWith('http://127.0.0.1:18765/')) throw new Error('Net');
    if (req.url.startsWith('http://127.0.0.1:18766/')) return { status: 200, text: JSON.stringify({ ok: true, matched: false }), headers: '' };
    if (req.url.startsWith('http://127.0.0.1:18767/')) return { status: 200, text: JSON.stringify({ ok: true, matched: true }), headers: '' };
    throw new Error('Timeout');
  };
  const vs = api.createVScreen(() => cfg, mockGm, null, () => { saved++; });
  const r = await vs.scan();
  assert.equal(r.ok, true);
  assert.equal(r.via, 'direct');
  assert.equal(r.url, 'http://127.0.0.1:18767');
  assert.equal(r.paired, true);
  assert.equal(cfg.vsUrl, 'http://127.0.0.1:18767');
  assert.equal(saved, 1);
  assert.equal(seen.length, 3);
});

test('v5 createVScreen.pair: avc_ POST body (no query string) & NEVER echoes plaintext code/token', async () => {
  const reqs = [];
  const cfg = { vsUrl: 'http://127.0.0.1:18767' };
  const secretCode = 'avc_onetime_secret_XYZ';
  const secretTok = 'avs_42_super_secret_TOKEN';
  let saved = 0;
  const mockGm = async (req) => {
    reqs.push(req);
    if (req.url.endsWith('/v2/pair/exchange')) {
      return { status: 200, text: JSON.stringify({ ok: true, token: secretTok }), headers: '' };
    }
    if (req.url.includes('/v2/ping')) {
      return { status: 200, text: JSON.stringify({ ok: true, matched: true }), headers: '' };
    }
    return { status: 404, text: '', headers: '' };
  };
  const vs = api.createVScreen(() => cfg, mockGm, null, () => { saved++; });

  const badUrl = await vs.pair({ code: secretCode, url: 'http://evil.com:18765' });
  assert.equal(badUrl.status, 'error');

  const res = await vs.pair({ code: secretCode });
  assert.equal(res.status, 'ok');
  assert.equal(cfg.vsToken, secretTok);
  assert.equal(saved, 1);
  assert.equal(res.output.includes(secretCode), false, 'Must NEVER echo plaintext code');
  assert.equal(res.output.includes(secretTok), false, 'Must NEVER echo plaintext token');

  const pairReq = reqs.find((r) => r.method === 'POST');
  assert.equal(pairReq.url, 'http://127.0.0.1:18767/v2/pair/exchange');
  assert.equal(pairReq.url.includes('?'), false, 'Code must NOT appear in URL query string');
  assert.equal(pairReq.anonymous, true);
  assert.deepEqual(JSON.parse(pairReq.body), { code: secretCode });

  // Direct token pairing saves, pings, and never echoes plaintext token
  const resTok = await vs.pair({ token: 'avs_99_manual_SECRET' });
  assert.equal(resTok.status, 'ok');
  assert.equal(cfg.vsToken, 'avs_99_manual_SECRET');
  assert.equal(resTok.output.includes('avs_99_manual_SECRET'), false);
});

test('v5 createVScreen: 403 BROWSER_REFUSED auto-switches to Termux relay (or honest error if offline)', async () => {
  const gmReqs = [];
  const relayCalls = [];
  const shotBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;

  const mockGm403 = async (req) => {
    gmReqs.push(req);
    if (req.url.includes('/v2/')) return { status: 403, text: JSON.stringify({ ok: false, code: 'BROWSER_REFUSED' }), headers: '' };
    if (req.url === 'http://127.0.0.1:3847/vscreen/shot/s1.jpg') {
      assert.equal(req.headers.Authorization, 'Bearer mcp-secret');
      assert.equal(req.responseType, 'arraybuffer');
      return { status: 200, text: '', response: shotBytes, headers: '' };
    }
    return { status: 404, text: '', headers: '' };
  };
  const mockRelay = async (tool, args) => {
    relayCalls.push({ tool, args });
    return { status: 'ok', output: '<screen-data>Settings</screen-data>\n[vscreen_shots: s1.jpg, ../evil.jpg]', headers: '' };
  };

  // With relay + Termux token -> switches automatically to relay & downloads shot via /vscreen/shot/
  const cfgWithRelay = { vsUrl: 'http://127.0.0.1:18765', vsToken: 'avs_1_tok', termuxUrl: 'http://127.0.0.1:3847', token: 'mcp-secret' };
  const vs1 = api.createVScreen(() => cfgWithRelay, mockGm403, mockRelay);
  const r1 = await vs1.run({ cmd: 'look' });
  assert.equal(r1.status, 'ok');
  assert.equal(r1.via, 'relay');
  assert.equal(vs1.state().via, 'relay');
  assert.equal(relayCalls.length, 1);
  assert.equal(relayCalls[0].tool, 'phone_vscreen');
  assert.equal(relayCalls[0].args.cmd, 'look');
  assert.equal(r1.files.length, 1);
  assert.equal(r1.files[0].name, 's1.jpg');
  assert.equal(r1.files[0].size, 4);

  // Without Termux token / relay -> returns honest BROWSER_REFUSED error
  const vs2 = api.createVScreen(() => ({ vsUrl: 'http://127.0.0.1:18765', vsToken: 'avs_1_tok' }), mockGm403, mockRelay);
  const r2 = await vs2.run({ cmd: 'look' });
  assert.equal(r2.status, 'error');
  assert.equal(r2.output, 'ERR 403 BROWSER_REFUSED: Agent-VScreen rejected Origin header; start Termux relay (pocket_mcp_server.py)');
});

test('v5 createVScreen.run: headers, SSRF shot filtering (max 4), ArrayBuffer fetch & confirm hint', async () => {
  const fetched = [];
  const pngBuf = new Uint8Array([137, 80, 78, 71, 1, 2]).buffer;
  let mode = 'ok';
  const mockGm = async (req) => {
    fetched.push(req);
    if (req.url.endsWith('/v2/run')) {
      assert.equal(req.headers['X-VScreen-Lang'], 'zh');
      assert.equal(req.headers.Authorization, 'Bearer avs_7_toksecret');
      assert.equal(req.anonymous, true);
      assert.equal(req.timeout, 75000);
      const body = JSON.parse(req.body);
      assert.equal(body.session, 'pocketmcp');
      assert.equal(body.request_id, 'req-9');
      if (mode === 'confirm') {
        return { status: 200, text: JSON.stringify({ ok: false, text: 'waiting', code: 'CONFIRM_PENDING', next: 'retry' }), headers: '' };
      }
      return {
        status: 200,
        text: JSON.stringify({
          ok: true,
          text: '<screen-data>Home</screen-data>',
          images: [
            'http://evil.com/v2/shot/bad1.jpg',
            'http://127.0.0.1:80/v2/shot/bad2.jpg',
            'file:///etc/passwd',
            'http://127.0.0.1:18767/v2/other/bad3.jpg',
            'http://127.0.0.1:18767/v2/shot/../bad4.jpg',
            'http://127.0.0.1:18767/v2/shot/s1.png',
            '/v2/shot/s2.jpg',
            's3.webp',
            'http://localhost:18767/v2/shot/s4.png',
            'http://127.0.0.1:18767/v2/shot/s5_over_cap.png',
          ],
        }),
        headers: '',
      };
    }
    assert.equal(req.responseType, 'arraybuffer');
    return { status: 200, text: '', response: pngBuf, headers: '' };
  };

  const vs = api.createVScreen(() => ({ vsUrl: 'http://127.0.0.1:18767', vsToken: 'avs_7_toksecret' }), mockGm);
  const r = await vs.run({ cmd: 'look', reqId: 'req-9' });
  assert.equal(r.status, 'ok');
  assert.equal(r.output, '<screen-data>Home</screen-data>');
  assert.deepEqual(r.files.map((f) => f.name), ['s1.png', 's2.jpg', 's3.webp', 's4.png']);
  assert.equal(r.files[0].type, 'image/png');
  assert.equal(r.files[1].type, 'image/jpeg');
  assert.equal(r.files[2].type, 'image/webp');
  assert.equal((await r.files[0].arrayBuffer()).byteLength, 6);
  // Ensure none of the malicious URLs were fetched
  assert.equal(fetched.some((x) => x.url.includes('evil.com') || x.url.includes(':80/') || x.url.includes('file:') || x.url.includes('other') || x.url.includes('..')), false);
  assert.equal(await vs.fetchShot('http://evil.com/v2/shot/x.jpg'), null);

  mode = 'confirm';
  const rc = await vs.run({ cmd: 'elevate system', reqId: 'req-9', attach_shot: false });
  assert.equal(rc.status, 'error');
  assert.match(rc.output, /[code=CONFIRM_PENDING next=retry]/);
  assert.match(rc.output, /请在手机 Agent-VScreen 强确认页点击允许后重试/);
});

test('v5 mock-DOM: sidebar vscreen card, bottom toggle capsule -> +vscreen prompt, welcome pills & v4 migration', async () => {
  const makeClassList = (el) => {
    const s = () => new Set(String(el._c || '').split(/\s+/).filter(Boolean));
    const sv = (x) => { el._c = [...x].join(' '); };
    return {
      toggle(c, f) { const x = s(); const n = f === undefined ? !x.has(c) : !!f; n ? x.add(c) : x.delete(c); sv(x); return n; },
      contains(c) { return s().has(c); },
    };
  };
  const makeEl = (tag = 'div', byId = new Map()) => {
    const attrs = new Map(), ls = new Map();
    let hv = '', tv = '';
    const el = {
      tagName: tag.toUpperCase(), _c: '', children: [], parentElement: null, style: {}, dataset: {}, value: '', files: [], disabled: false,
      offsetParent: {}, scrollHeight: 100, scrollTop: 0, clientHeight: 400,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); if (v) byId.set(String(v), el); },
      get className() { return el._c; },
      set className(v) { el._c = String(v || ''); },
      get textContent() { return tv; },
      set textContent(v) { tv = String(v ?? ''); },
      get innerText() { return tv; },
      get innerHTML() { return hv; },
      set innerHTML(v) {
        hv = v && typeof v === 'object' && '__html' in v ? v.__html : String(v ?? '');
        for (const m of hv.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)) {
          const im = m[2].match(/\bid="([^"]+)"/i);
          if (im) { const ch = makeEl(m[1], byId); ch.id = im[1]; ch.parentElement = el; byId.set(ch.id, ch); }
        }
      },
      appendChild(c) { c.parentElement = el; el.children.push(c); if (c.id) byId.set(c.id, c); return c; },
      remove() {},
      getAttribute(k) { return attrs.get(k) ?? null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      hasAttribute(k) { return attrs.has(k); },
      addEventListener(e, fn) { (ls.get(e) || ls.set(e, []).get(e)).push(fn); },
      dispatchEvent(ev) { if (!ev.target) ev.target = el; (ls.get(ev.type) || []).forEach((f) => f(ev)); return true; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 80, height: 30 }; },
      closest(sel) { return sel === 'button' && el.tagName === 'BUTTON' ? el : null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      attachShadow() {
        const m = new Map(), sr = makeEl('#sr', m);
        sr.getElementById = (id) => m.get(id) || null;
        sr.appendChild = (c) => {
          sr.children.push(c);
          const od = Object.getOwnPropertyDescriptor(c, 'innerHTML');
          Object.defineProperty(c, 'innerHTML', {
            get: od.get,
            set(v) {
              od.set.call(c, v);
              const str = v && typeof v === 'object' && '__html' in v ? v.__html : String(v ?? '');
              for (const x of str.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)) {
                const im = x[2].match(/\bid="([^"]+)"/i);
                if (im) { const nd = makeEl(x[1], m); nd.id = im[1]; m.set(nd.id, nd); }
              }
            },
          });
          return c;
        };
        el.shadowRoot = sr;
        return sr;
      },
      focus() {}, click() {}, matches() { return false; },
    };
    el.classList = makeClassList(el);
    return el;
  };

  const docIds = new Map(), mount = makeEl('div', docIds), body = makeEl('body', docIds), html = makeEl('html', docIds), ed = makeEl('div', docIds);
  const store = { pmcp_v4: JSON.stringify({ mode: 'browser', variant: 'B', cats: ['工作', '学习', '个人', '自定义'], custom: 'from_v4' }) };
  const ctx = vm.createContext({
    console, URL, TextEncoder, TextDecoder, navigator: {}, innerWidth: 390, innerHeight: 844,
    location: { href: 'https://gemini.google.com/app' },
    Event: class { constructor(type) { this.type = type; } },
    MutationObserver: class { observe() {} },
    HTMLTextAreaElement: { prototype: { value: '' } },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    matchMedia: () => ({ matches: false }),
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
    indexedDB: { open: () => ({}) },
    GM_getValue: (k, d) => (k in store ? store[k] : d),
    GM_setValue: (k, v) => { store[k] = v; },
    document: {
      documentElement: html, body,
      createElement: (tag) => makeEl(tag, docIds),
      querySelectorAll: (sel) => (sel.includes('rich-textarea') ? [ed] : []),
      addEventListener: () => {},
    },
    __PMCP_MOUNT__: mount,
    __PMCP_AUTO_OPEN__: true,
  });
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.runInContext(SRC, ctx, { filename: 'pocket-mcp-g.user.js' });

  const sr = mount.children[0].shadowRoot;
  const sbHtml = sr.getElementById('sb').innerHTML;
  for (const label of ['📱 副屏', '直连', '启用', '配对', '扫端口', '👁 看屏', '✓ 结束', '自定义']) {
    assert.ok(sbHtml.includes(label), 'Sidebar missing: ' + label);
  }
  const cinHtml = sr.getElementById('cin').innerHTML;
  for (const pill of ['📋 整理', '🔍 搜索', '📱 开设置', '👁 看副屏']) {
    assert.ok(cinHtml.includes(pill), 'Welcome missing pill: ' + pill);
  }

  // Click bottom bar vscreen toggle -> saves vsOn:true in pmcp_v5 & sends +vscreen prompt
  const vsBtn = makeEl('button', docIds);
  vsBtn.dataset.a = 'vst';
  const ev = new ctx.Event('click'); ev.target = vsBtn;
  sr.dispatchEvent(ev);
  assert.equal(JSON.parse(store.pmcp_v5).vsOn, true);
  assert.equal(JSON.parse(store.pmcp_v5).custom, 'from_v4');

  sr.getElementById('ci').value = '帮我看屏幕';
  sr.getElementById('sbtn').onclick();
  assert.ok(ed.textContent.includes('phone_vscreen(cmd,session?,attach_shot?)'), 'Prompt must include +vscreen when toggled on');
  assert.ok(ed.textContent.includes('帮我看屏幕'));
});
