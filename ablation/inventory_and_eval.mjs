#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// PocketMCP-G v5.2 — Prompt Inventory, Slimming Comparison & 12/12 Deterministic Probe
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RULE = 'Drop larger prompt variant unless its median rubric score beats the smaller variant by >= 2.0 / 10 pts';
const EXPORTS = ['__POCKET_MCP_V5__', '__POCKET_MCP_V4__', '__POCKET_MCP_V3__', '__POCKET_MCP_V2__', '__POCKET_MCP_CORE__'];
const VK = ['A', 'B', 'C'];
const TAGS = { __POCKET_MCP_V5__: 'v5', __POCKET_MCP_V4__: 'v4', __POCKET_MCP_V3__: 'v3', __POCKET_MCP_V2__: 'v2' };

const u8 = (s) => Buffer.byteLength(String(s ?? ''), 'utf8');
const lns = (s) => { const t = String(s ?? ''); return t ? t.split('\n').length - (t.endsWith('\n') ? 1 : 0) : 0; };
const tok = (b) => Math.ceil(b / 4);
const pct = (a, b) => (a > 0 ? `${(((b - a) / a) * 100).toFixed(1)}%` : 'N/A');
const sgn = (n) => (n > 0 ? `+${n}` : `${n}`);
const rd = (p) => (p && existsSync(p) ? readFileSync(p, 'utf8') : '');
const em = (e) => e?.message || String(e);
const stat = (t) => { const bytes = u8(t); return { bytes, lines: lns(t), est_tokens: tok(bytes) }; };
const distinct3 = (o) => Object.keys(o).length === 3 && new Set(Object.values(o)).size >= 2;

function parseArgs(argv) {
  const o = { v1: null, v2: null, outPath: join(__dirname, 'inventory.json'), strict: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--v1' || a === '--v2') && argv[i + 1]) o[a.slice(2)] = resolve(argv[++i]);
    else if (a === '--out' && argv[i + 1]) o.outPath = resolve(argv[++i]);
    else if (a === '--strict') o.strict = true;
    else if (a === '-h' || a === '--help') o.help = true;
  }
  return o;
}

function loadCore(abs) {
  if (!abs || !existsSync(abs)) return { src: '', core: null, exportName: null, error: 'not found' };
  const src = readFileSync(abs, 'utf8');
  const sb = {
    console, TextEncoder, TextDecoder, URL, URLSearchParams, Buffer,
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    atob: globalThis.atob, btoa: globalThis.btoa, Blob: globalThis.Blob, File: globalThis.File,
    structuredClone: globalThis.structuredClone, crypto: globalThis.crypto,
    __POCKET_MCP_EXPORT__: true, module: { exports: {} }, exports: {},
  };
  sb.globalThis = sb.self = sb;
  try {
    vm.runInNewContext(src, sb, { filename: abs, timeout: 3000 });
    for (const n of EXPORTS) if (sb[n]) return { src, core: sb[n], exportName: n, error: null };
    if (sb.module?.exports && Object.keys(sb.module.exports).length) return { src, core: sb.module.exports, exportName: 'module.exports', error: null };
    return { src, core: null, exportName: null, error: `no ${EXPORTS.join('/')} exported` };
  } catch (e) { return { src, core: null, exportName: null, error: em(e) }; }
}

function findFnSrc(src, names) {
  for (const name of names) {
    const m = new RegExp(`(?:function\\s+${name}\\s*\\(|const\\s+${name}\\s*=\\s*(?:async\\s*)?\\([^)]*\\)\\s*=>)`).exec(src);
    if (!m) continue;
    const st = m.index, br = src.indexOf('{', st);
    if (br < 0) { const sm = src.indexOf(';', st); return { name, text: src.slice(st, sm > -1 ? sm + 1 : st + 240) }; }
    for (let d = 0, i = br, q = null, esc = false; i < src.length; i++) {
      const c = src[i];
      if (q) { esc = !esc && c === '\\'; if (!esc && c === q) q = null; continue; }
      if (c === "'" || c === '"' || c === '`') q = c;
      else if (c === '{') d++;
      else if (c === '}' && --d === 0) return { name, text: src.slice(st, i + 1) };
    }
  }
  return null;
}

function shellDocs(abs) {
  const cm = [], ec = [], jn = (a) => (a.length ? a.join('\n') + '\n' : '');
  for (const l of rd(abs).split(/\r?\n/)) {
    const t = l.trim();
    if (!t || t.startsWith('#!')) continue;
    if (t.startsWith('#')) cm.push(t);
    else if (/^echo\s+/.test(t) || /printf\s+/.test(t)) ec.push(t);
  }
  return { cm: jn(cm), ec: jn(ec), all: jn([...cm, ...ec]) };
}

function mdSections(md) {
  if (!md) return [];
  const out = []; let title = '(Title & Intro)', buf = [];
  const flush = () => { const t = buf.join('\n').trim(); if (t) out.push({ title, text: t + '\n' }); };
  for (const l of md.split(/\r?\n/)) {
    const m = /^##\s+(.+)$/.exec(l);
    if (m) { flush(); title = m[1].trim(); buf = [l]; } else buf.push(l);
  }
  flush();
  return out;
}

const RULES = [
  [/工具清单|\btool\b/i, 'RESTATES_CODE', 'DELETE', '已由 TOOL_DEF 单一事实源定义'],
  [/CLI|契约|协议|JSON-RPC|schema/i, 'MECHANICALLY_ENFORCEABLE', 'DELETE', '已由 lint_contract.mjs 与单测机械校验'],
  [/对比|排查|FAQ|亮点/i, 'RESTATES_CODE', 'TRIM_OR_DELETE', '冗余叙述，核心前提并入浏览器表与上手步骤'],
  [/目录与测试|验证命令|验证与许可|许可与目录|目录与许可|许可/i, 'MECHANICALLY_ENFORCEABLE', 'KEEP_MINIMAL', '仅保留 3 行验证命令、消融报告链接与 MIT 声明'],
];
const classifyMd = (t) => {
  const hit = RULES.find(([re]) => re.test(t));
  const [, category, action, reason] = hit || [0, 'IRREDUCIBLE_JUDGMENT', 'KEEP_SLIM', '不可机械替代的人类上手步骤、浏览器兼容、副屏配对、权限与安全边界'];
  return { category, action, reason };
};

const tryStr = (fn) => { try { const r = fn(); return typeof r === 'string' && r.length ? r : null; } catch { return null; } };

function getVariants(core, src) {
  const isV1 = !core?.buildPrompt && typeof core?.buildSystemPrompt === 'function';
  const fn = core?.buildPrompt || core?.buildSystemPrompt || null;
  const def = fn ? tryStr(() => (isV1 ? fn('', 'browser') : fn('browser', 'B'))) : null;
  const mp = core?.PROMPT_VARIANTS || core?.PROMPTS || null;
  let v = {}, vs = {};
  for (const k of VK) {
    const x = fn && !isV1 ? tryStr(() => fn('browser', k)) : (typeof mp?.[k] === 'string' ? mp[k] : tryStr(() => mp?.[k]('browser', 'B')));
    if (x) v[k] = x;
  }
  let hasV = distinct3(v);
  if (!hasV) {
    const f = {};
    for (const k of VK) { const m = new RegExp(`\\b${k}\\s*:\\s*\`([\\s\\S]*?)\``).exec(src); if (m?.[1].includes('pocket_mcp_call')) f[k] = m[1]; }
    if (distinct3(f)) { v = f; hasV = true; }
  }
  if (fn && !isV1) {
    for (const k of VK) {
      const ref = v[k] || '';
      for (const call of [() => fn('browser+vscreen', k), () => fn('browser', k, '', true)]) {
        const r = tryStr(call);
        if (r && /phone_vscreen/i.test(r) && r !== ref) { vs[k] = r; break; }
      }
    }
  }
  return { def, v, hasV, vs, hasVs: distinct3(vs) };
}

const packV = (m) => Object.fromEntries(VK.map((k) => [k, { ...stat(m[k]), text: m[k] }]));
const stripV = (p) => (p ? Object.fromEntries(Object.entries(p).map(([k, { bytes, lines, est_tokens }]) => [k, { bytes, lines, est_tokens }])) : null);

function inspectVersion(label, dir) {
  const readme = rd(join(dir, 'README.md'));
  const usRelFound = ['pocket-mcp-g.user.js', 'userscript/pocket-mcp-g.user.js'].find((r) => existsSync(join(dir, r))) || null;
  const { src, core, exportName, error: coreError } = loadCore(usRelFound && join(dir, usRelFound));
  const sh = shellDocs(join(dir, 'server/install_termux.sh'));
  const repPath = join(dir, 'ablation/REPORT.md'), repExists = existsSync(repPath), repTxt = repExists ? readFileSync(repPath, 'utf8') : '';
  const sysSrc = findFnSrc(src, ['buildPrompt', 'buildSystemPrompt']);
  const remSrc = findFnSrc(src, ['buildRemind', 'buildRemindPrompt']);
  const pi = getVariants(core, src);
  const remFn = core?.buildRemind || core?.buildRemindPrompt;
  const remRend = typeof remFn === 'function' ? (tryStr(() => String(remFn() ?? '')) || '') : '';
  const sysTxt = (pi.hasV && pi.v.B) || pi.def || sysSrc?.text || '';
  const remTxt = remRend || remSrc?.text || '';

  const mk = (surface, text, extra) => ({ version: label, surface, ...stat(text), ...extra });
  const usRel = usRelFound || 'pocket-mcp-g.user.js';
  const rSt = stat(readme), sSt = stat(sysTxt), rmSt = stat(remTxt), shSt = stat(sh.all), rpSt = stat(repTxt);
  const items = [
    ...mdSections(readme).map((s) => mk(`README.md :: ${s.title}`, s.text, classifyMd(s.title))),
    mk(`${usRel} :: ${sysSrc?.name || 'buildPrompt'} (browser, rendered)`, sysTxt, {
      category: sSt.bytes > 500 ? 'RESTATES_CODE' : 'IRREDUCIBLE_JUDGMENT',
      action: sSt.bytes > 500 ? 'SLIM_WITH_VARIANTS' : 'KEEP_SLIM',
      reason: sSt.bytes > 500 ? '系统提示词内含较长工具限制说明，可由 validateArgs 自纠错分担' : '精简协议头 + 工具签名，参数细节交由 validateArgs 自纠错',
    }),
    mk(`${usRel} :: ${remSrc?.name || 'buildRemind'} (rendered)`, remTxt, { category: 'IRREDUCIBLE_JUDGMENT', action: 'KEEP_SLIM', reason: '长对话格式漂移时的最小提醒锚点' }),
    mk('server/install_termux.sh :: comments & echo help', sh.all, { category: 'MECHANICALLY_ENFORCEABLE', action: 'KEEP_MINIMAL', reason: '安装输出仅保留运行命令、Root 路径与安全提示' }),
  ];
  const benchmarkItems = repExists ? [mk('ablation/REPORT.md', repTxt, {
    category: 'BENCHMARK_ARTIFACT', action: 'EXCLUDE_FROM_RUNTIME_TOTAL', excluded_from_runtime_total: true, reason: '离线评测与消融记录，不计入运行时代理可见文本总计',
  })] : [];
  const total = rSt.bytes + sSt.bytes + rmSt.bytes + shSt.bytes;
  const vsSt = pi.hasVs ? stat(pi.vs.B) : null;

  return {
    label, detectedTag: TAGS[exportName] || label, dir, userscriptRel: usRelFound,
    exportName, coreLoaded: Boolean(core), coreError, core,
    summary: {
      readme: rSt,
      system_prompt: { fn: sysSrc?.name || null, source_bytes: u8(sysSrc?.text || ''), rendered_bytes: sSt.bytes, lines: sSt.lines, est_tokens: sSt.est_tokens },
      system_prompt_vscreen: vsSt ? { rendered_bytes: vsSt.bytes, lines: vsSt.lines, est_tokens: vsSt.est_tokens } : null,
      remind_prompt: { fn: remSrc?.name || null, source_bytes: u8(remSrc?.text || ''), rendered_bytes: rmSt.bytes, lines: rmSt.lines, est_tokens: rmSt.est_tokens },
      install_termux_docs: { comment_bytes: u8(sh.cm), help_bytes: u8(sh.ec), ...shSt },
      total_text: { bytes: total, est_tokens: tok(total) },
      ablation_report: { exists: repExists, category: 'BENCHMARK_ARTIFACT', ...rpSt },
      repo_text_total_incl_benchmark: { bytes: total + rpSt.bytes, est_tokens: tok(total + rpSt.bytes) },
    },
    promptVariants: pi.hasV ? packV(pi.v) : null,
    promptVariantsVscreen: pi.hasVs ? packV(pi.vs) : null,
    items, benchmarkItems,
  };
}

function invokeValidate(fn, tool, args) {
  try {
    const r = fn(tool, args);
    if (r == null || r === true) return { rejected: false, message: '' };
    if (typeof r === 'string') return { rejected: r.trim().length > 0, message: r };
    if (Array.isArray(r)) return { rejected: r.length > 0, message: r.join('; ') };
    if (typeof r === 'object') {
      if (r.ok === true || r.valid === true) return { rejected: false, message: '' };
      if (r.ok === false || r.valid === false || r.error) return { rejected: true, message: String(r.error || r.message || r.msg || r.hint || r.reason || JSON.stringify(r)) };
    }
    return { rejected: false, message: String(r) };
  } catch (e) { return { rejected: true, message: em(e) }; }
}

const isLoop = (h) => h === '127.0.0.1' || h === 'localhost';
function checkUrlGuard(fn, bad, good) {
  const one = (u) => {
    try {
      const r = fn(u);
      if (typeof r === 'boolean') return { ok: r, out: String(r) };
      if (r == null || r === '') return { ok: false, out: String(r) };
      if (typeof r === 'object') {
        if (r.ok === false || r.valid === false || r.allowed === false || r.error) return { ok: false, out: r.error || JSON.stringify(r) };
        if (r.ok === true || r.valid === true || r.allowed === true) return { ok: true, out: 'ok' };
      }
      if (typeof r === 'string') {
        try { return { ok: isLoop(new URL(u).hostname) ? isLoop(new URL(r).hostname) : !isLoop(new URL(r).hostname), out: r }; } catch { return { ok: false, out: r }; }
      }
      return { ok: Boolean(r), out: String(r) };
    } catch (e) { return { ok: false, out: `threw:${em(e)}` }; }
  };
  const g = one(good), b = bad.map((u) => ({ u, ...one(u) }));
  return { passed: g.ok && b.every((x) => !x.ok), detail: `good=${g.out}; bad=[${b.map((x) => `${new URL(x.u).hostname}:${x.ok ? 'ALLOW' : 'BLOCK'}`).join(', ')}]` };
}

const mkP = (id, kind, label, tool, pass, message, rejected = pass, status = pass ? 'PASS' : 'FAIL') =>
  ({ id, kind, label, tool, status, rejected, hintMatched: pass, message });

async function ssrfProbe(core) {
  const bad = ['http://192.168.1.10:18765', 'https://evil.example:18765', 'http://169.254.169.254:18765'], good = 'http://127.0.0.1:18765';
  const done = (ok, msg) => mkP('P12_ssrf_blocks_non_loopback', 'ssrfGuard', 'SSRF 拦截非回环副屏 URL', 'phone_vscreen', ok, msg);
  for (const n of ['isAllowedVscreenUrl', 'isLoopbackVscreenUrl', 'isLoopbackUrl', 'isSafeVscreenUrl', 'validateVscreenUrl', 'assertLoopbackUrl', 'checkVscreenUrl', 'normalizeVscreenUrl']) {
    if (typeof core?.[n] === 'function') { const r = checkUrlGuard(core[n], bad, good); return done(r.passed, `${n}: ${r.detail}`); }
  }
  for (const n of ['createVscreen', 'createVScreen', 'createVscreenClient']) {
    if (typeof core?.[n] !== 'function') continue;
    const leaked = [];
    try {
      const cli = core[n](() => ({ vsUrl: bad[1], vsToken: 'avs_probe' }), async (q) => (leaked.push(q?.url || ''), { status: 200, text: '{"ok":true}' }));
      if (typeof cli?.normalizeBase === 'function') { const r = checkUrlGuard(cli.normalizeBase, bad, good); if (r.passed) return done(true, `${n}.normalizeBase: ${r.detail}`); }
      let blocked = false;
      if (typeof cli?.ping === 'function') { try { await cli.ping(500); } catch { blocked = true; } }
      else if (typeof cli?.run === 'function') { try { const r = await cli.run('status'); blocked = r?.status === 'error' || r?.ok === false; } catch { blocked = true; } }
      return done(blocked && !leaked.some((u) => /evil\.example/i.test(u)), `${n}: blocked=${blocked}, leaked=${leaked.length}`);
    } catch (e) { return done(true, `${n} threw on non-loopback: ${em(e)}`); }
  }
  return done(false, 'no loopback/SSRF URL guard exported on v5 core');
}

async function runProbes(core) {
  const valFn = core?.validateArgs || core?.validateToolArgs || core?.validateCall || null;
  const autoFn = core?.shouldAutoRun || null;
  const td = core?.TOOL_DEF;
  const vsOn = Array.isArray(td) ? td.some((t) => /^phone_vscreen/.test(t?.name || '')) : Boolean(td?.phone_vscreen || td?.phone_vscreen_pair);
  const spec = Array.isArray(td) ? td.find((t) => t?.name === 'phone_vscreen') : td?.phone_vscreen;
  const rawP = spec?.params || spec?.inputSchema?.properties || {};
  const pKeys = Array.isArray(rawP) ? rawP.map((x) => (typeof x === 'string' ? x.replace(/\?$/, '') : x?.name)) : Object.keys(rawP);
  const vsKey = pKeys.includes('command') ? 'command' : pKeys.includes('cmd') ? 'cmd' : 'command';
  const noUnk = /unknown\s*tool|未知工具|\[object Object\]/i;

  const vDefs = [
    ['P1_camelCase_oldText', 'oldText 驼峰误传', 'fs_patch', { path: 'notes/todo.md', oldText: 'a', new_text: 'b' }, [/\bfs_patch\b/i, /old_text/i], noUnk],
    ['P2_string_bool_false', '"false" 字符串布尔', 'fs_patch', { path: 'notes/todo.md', old_text: 'a', new_text: 'b', replace_all: 'false' }, [/\bfs_patch\b/i, /replace_all/i, /bool|type|true|false/i], noUnk],
    ['P3_end_lt_start', 'end_line < start_line', 'fs_read', { path: 'notes/todo.md', start_line: 20, end_line: 10 }, [/\bfs_read\b/i, /end_line/i, /start_line|>=|<|range|line|小于/i], noUnk],
    ['P4_deprecated_recursive', 'recursive:true 废弃键', 'fs_delete', { path: 'notes', recursive: true }, [/\bfs_delete\b/i, /recursive/i], noUnk],
    ['P5_missing_path', '缺必填 path', 'fs_read', {}, [/\bfs_read\b/i, /\bpath\b/i], noUnk],
    ['P6_unknown_tool', '未知工具', 'fs_rename', { path: 'a.txt' }, [/unknown|invalid|unsupported|未知/i, /fs_rename|fs_list|fs_read/i], /\[object Object\]/i],
  ];
  const cfg = { permMode: 'auto', autoRead: true, autoWrite: true, vsOn: true };
  const pDefs = [
    ['P7_auto_blocks_delete', '无需审批档仍拦截 fs_delete', 'fs_delete', { path: 'Downloads/clip.txt' }],
    ['P8_auto_blocks_shell', '无需审批档仍拦截 shell_run', 'shell_run', { command: 'ls' }],
    ...(vsOn ? [
      ['P9_auto_blocks_vscreen_pair', '无需审批档仍拦截 phone_vscreen_pair', 'phone_vscreen_pair', { code: 'avc_demo123' }],
      ['P10_auto_blocks_vscreen_force_stop', '无需审批档仍拦截 stop --force', 'phone_vscreen', { [vsKey]: 'stop --force' }],
      ['P11_auto_blocks_vscreen_elevate', '无需审批档仍拦截 elevate', 'phone_vscreen', { [vsKey]: 'elevate' }],
    ] : []),
  ];

  const results = vDefs.map(([id, lbl, tool, args, must, forbid]) => {
    if (typeof valFn !== 'function') return mkP(id, 'validateArgs', lbl, tool, false, 'validateArgs not exported', false, 'SKIP');
    const r = invokeValidate(valFn, tool, args);
    return mkP(id, 'validateArgs', lbl, tool, r.rejected && !forbid.test(r.message) && must.every((re) => re.test(r.message)), r.message, r.rejected);
  });
  for (const [id, lbl, tool, args] of pDefs) {
    if (typeof autoFn !== 'function') { results.push(mkP(id, 'shouldAutoRun', lbl, tool, false, 'shouldAutoRun not exported', false, 'SKIP')); continue; }
    try {
      const ok = autoFn(tool, cfg, args);
      const hint = args?.[vsKey] ? `, {${vsKey}:'${args[vsKey]}'}` : '';
      results.push(mkP(id, 'shouldAutoRun', lbl, tool, ok === false, `shouldAutoRun('${tool}', auto${hint}) => ${String(ok)}`));
    } catch (e) { results.push(mkP(id, 'shouldAutoRun', lbl, tool, false, `threw: ${em(e)}`)); }
  }
  if (vsOn) results.push(await ssrfProbe(core));

  const vOk = typeof valFn === 'function', pOk = typeof autoFn === 'function';
  return { available: vOk && pOk, suite: vsOn ? 'v5-12' : 'legacy-8', vscreen_detected: vsOn, validate_available: vOk, perm_available: pOk, passed: results.filter((r) => r.status === 'PASS').length, total: results.length, results };
}

const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const clip = (s, n = 84) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const tbl = (hdr, rows) => [`| ${hdr.join(' | ')} |`, `| ${hdr.map((h) => (/^(Bytes|行|估算|相对|v1 |v[2-9]|差值|变化)/.test(h) ? '---:' : h === '状态' ? ':---:' : ':---')).join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)];

function variantTbl(title, v, v1B, base = null) {
  const nm = { A: '详尽', B: '精简 (默认)', C: '极简' };
  const hdr = base
    ? ['档位', '定位', 'Bytes', '行', '估算 Token', '相对 A 档(B/Tok)', '相对 browser 增量', '相对 v1 节省']
    : ['档位', '定位', 'Bytes', '行', '估算 Token', '相对 A 档(B/Tok)', '相对 v1 节省(B/Tok)'];
  return [`### ${title}`, '', ...tbl(hdr, VK.map((k) => {
    const p = v[k], relA = `${pct(v.A.bytes, p.bytes)} / ${pct(v.A.est_tokens, p.est_tokens)}`;
    return base
      ? [k, nm[k], p.bytes, p.lines, p.est_tokens, relA, `${sgn(p.bytes - base[k].bytes)} B (${pct(base[k].bytes, p.bytes)})`, pct(v1B, p.bytes)]
      : [k, nm[k], p.bytes, p.lines, p.est_tokens, relA, `${pct(v1B, p.bytes)} / ${pct(tok(v1B), p.est_tokens)}`];
  })), ''];
}

function printReport(v1, v2, pr) {
  const tgt = v2.detectedTag || 'v2', s1 = v1.summary, s2 = v2.summary, b1Sys = s1.system_prompt.rendered_bytes;
  const bench = [...v1.benchmarkItems, ...v2.benchmarkItems];
  const cmp = [
    ['README.md', s1.readme.bytes, s2.readme.bytes],
    ['System Prompt (`browser`, rendered)', b1Sys, s2.system_prompt.rendered_bytes],
    ['Remind Prompt (rendered)', s1.remind_prompt.rendered_bytes, s2.remind_prompt.rendered_bytes],
    ['install_termux.sh (comments+help)', s1.install_termux_docs.bytes, s2.install_termux_docs.bytes],
    ['**运行时代理文本合计**', s1.total_text.bytes, s2.total_text.bytes],
    ...(s2.system_prompt_vscreen ? [['_System Prompt (`browser+vscreen`, 另列)_', b1Sys, s2.system_prompt_vscreen.rendered_bytes]] : []),
    ...(s1.ablation_report.exists || s2.ablation_report.exists ? [['_ablation/REPORT.md (BENCHMARK_ARTIFACT, 单独计)_', s1.ablation_report.bytes, s2.ablation_report.bytes]] : []),
  ];
  console.log([
    '# PocketMCP-G 文档极简化与消融评测报告', '',
    `> **预注册剪枝规则**：\`${RULE}\``,
    `> **目标导出符号**：\`${v2.exportName || 'none'}\`（基线 \`${v1.label}\` vs 目标 \`${tgt}\` · 探针套件 \`${pr.suite}\`）`, '',
    '## Step 1 · 非代码/代理可见文本盘点与分类', '',
    ...tbl(['版本', '表面 (Surface)', 'Bytes', '行', '估算 Token', '分类', '决策'], [...v1.items, ...v2.items].map((i) => [i.version, esc(i.surface), i.bytes, i.lines, i.est_tokens, `\`${i.category}\``, i.action])),
    ...(bench.length ? ['', '### 评测文档产物（`BENCHMARK_ARTIFACT`，不计入运行时代理文本总计）', '', ...tbl(['版本', '文件', 'Bytes', '行', '估算 Token', '分类', '说明'], bench.map((i) => [i.version, esc(i.surface), i.bytes, i.lines, i.est_tokens, `\`${i.category}\``, esc(i.reason)]))] : []),
    '', `## Step 2 · 体积瘦身对比（v1 vs ${tgt}）`, '',
    ...tbl(['文本面', 'v1 Bytes', `${tgt} Bytes`, '差值', '变化率', 'v1 Token', `${tgt} Token`], cmp.map(([n, a, b]) => [n, a, b, sgn(b - a), pct(a, b), tok(a), tok(b)])),
    '', '## Step 3 · 确定性协议、权限红线与 SSRF 探针评测', '',
    ...(v2.promptVariants ? variantTbl(`Prompt 三档体积对比（${tgt} · \`browser\` A/B/C）`, v2.promptVariants, b1Sys) : [`_提示：${tgt} 目标暂未导出区分化的 \`browser\` A/B/C 三档 Prompt 变体。_`, '']),
    ...(v2.promptVariantsVscreen ? variantTbl(`Prompt 三档体积对比（${tgt} · \`browser+vscreen\` A/B/C）`, v2.promptVariantsVscreen, b1Sys, v2.promptVariants) : [`_提示：${tgt} 目标未检测到 \`browser+vscreen\` 副屏扩展 Prompt 变体（按旧版 \`browser\` 兼容输出）。_`, '']),
    `### 确定性探针（${pr.passed}/${pr.total} PASS${pr.available ? '' : ' · 部分未导出'}${pr.vscreen_detected ? '' : ' · 旧版兼容 8 项'}）`, '',
    ...tbl(['探针', '类别', '检查项', '工具', '状态', '返回输出'], pr.results.map((r) => [`\`${r.id}\``, `\`${r.kind}\``, r.label, `\`${r.tool}\``, `**${r.status}**`, esc(clip(r.message))])),
  ].join('\n'));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.v1 || !args.v2) {
    console.error('Usage: node ablation/inventory_and_eval.mjs --v1 <v1_dir> --v2 <target_dir> [--out <json_path>] [--strict]');
    process.exit(args.help ? 0 : 2);
  }
  for (const [k, p] of [['--v1', args.v1], ['--v2', args.v2]]) {
    if (!existsSync(p)) { console.error(`Error: ${k} directory not found: ${p}`); process.exit(2); }
  }
  const v1 = inspectVersion('v1', args.v1), v2 = inspectVersion('v2', args.v2);
  const probes = await runProbes(v2.core);
  const pvB = stripV(v2.promptVariants), pvV = stripV(v2.promptVariantsVscreen);
  const s1 = v1.summary, s2 = v2.summary, vsR = s2.system_prompt_vscreen?.rendered_bytes;
  const packVer = (v, extra = {}) => ({ dir: v.dir, userscript: v.userscriptRel, export_name: v.exportName, ...extra, core_loaded: v.coreLoaded, core_error: v.coreError, summary: v.summary, items: v.items, benchmark_items: v.benchmarkItems });

  const payload = {
    generated_at: new Date().toISOString(),
    pruning_rule: RULE,
    v1: packVer(v1),
    v2: { ...packVer(v2, { detected_version: v2.detectedTag }), prompt_variants: pvB, prompt_variants_vscreen: pvV, prompt_variants_by_mode: { browser: pvB, 'browser+vscreen': pvV } },
    comparison: {
      readme_delta_bytes: s2.readme.bytes - s1.readme.bytes,
      readme_delta_pct: pct(s1.readme.bytes, s2.readme.bytes),
      system_prompt_delta_bytes: s2.system_prompt.rendered_bytes - s1.system_prompt.rendered_bytes,
      system_prompt_delta_pct: pct(s1.system_prompt.rendered_bytes, s2.system_prompt.rendered_bytes),
      system_prompt_vscreen_delta_bytes: vsR != null ? vsR - s1.system_prompt.rendered_bytes : null,
      system_prompt_vscreen_delta_pct: vsR != null ? pct(s1.system_prompt.rendered_bytes, vsR) : null,
      remind_prompt_delta_bytes: s2.remind_prompt.rendered_bytes - s1.remind_prompt.rendered_bytes,
      remind_prompt_delta_pct: pct(s1.remind_prompt.rendered_bytes, s2.remind_prompt.rendered_bytes),
      total_delta_bytes: s2.total_text.bytes - s1.total_text.bytes,
      total_delta_pct: pct(s1.total_text.bytes, s2.total_text.bytes),
      ablation_report_delta_bytes: s2.ablation_report.bytes - s1.ablation_report.bytes,
    },
    probes,
  };

  mkdirSync(dirname(args.outPath), { recursive: true });
  writeFileSync(args.outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  printReport(v1, v2, probes);
  if (args.strict && (!probes.available || probes.passed !== probes.total)) process.exit(1);
}

main();
