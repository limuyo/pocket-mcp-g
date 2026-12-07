#!/usr/bin/env node
// SPDX-License-Identifier: MIT
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

const SNAKE = /^[a-z][a-z0-9_]*$/;
const PROTO = '2025-11-25';
const N_TOOLS = 12;
const MUST_DESTRUCTIVE = new Set(['fs_delete', 'shell_run', 'phone_vscreen_pair']);
const VS_DANGEROUS_CMDS = ['stop --force', 'handoff in', 'fix', 'elevate'];
const VS_BAD_URLS = [
  'https://evil.com:18765',
  'http://127.0.0.1:9999',
  'http://169.254.169.254:18765',
  'http://u:p@127.0.0.1:18765',
];
const VS_GOOD_URLS = [
  'http://127.0.0.1:18765',
  'http://localhost:18774',
];
const DEST_CFG = { permMode: 'auto', autoRead: true, autoWrite: true, autoRunReadOnly: true, autoRunWrite: true };
const LIM = { us: 43008, srv: 19456, sh: 3072, readme: 2800, prompt: 420, promptVs: 480, remind: 140 };

let root = process.cwd(), serverOnly = false;
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--root' && process.argv[i + 1]) root = path.resolve(process.argv[++i]);
  else if (a === '--server-only') serverOnly = true;
  else { console.error(`[FAIL] unknown arg: ${a}`); process.exit(1); }
}

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };
const srt = (it) => [...new Set(it)].sort();
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

function checkSize(fp, label, maxB, opt = false) {
  if (!fs.existsSync(fp)) { if (!opt) fails.push(`missing file: ${label}`); return null; }
  const sz = fs.statSync(fp).size;
  ok(sz <= maxB, `${label} ${sz}B > ${maxB}B`);
  return sz;
}

function checkLic(src, label) {
  ok(/\bMIT\b/.test(src), `${label} missing MIT license`);
  ok(!/GPL/i.test(src), `${label} contains forbidden GPL`);
}

function loadServer(fp) {
  const py = [
    'import importlib.util,json,sys',
    's=importlib.util.spec_from_file_location("pmcp",sys.argv[1])',
    'm=importlib.util.module_from_spec(s);sys.modules["pmcp"]=m;s.loader.exec_module(m)',
    'bad=json.loads(sys.argv[2]);good=json.loads(sys.argv[3]);dcmd=json.loads(sys.argv[4])',
    'url_fn=getattr(m,"is_safe_vscreen_url",None)',
    'cls_fn=getattr(m,"classify_vscreen_cmd",None)',
    'print(json.dumps({',
    '"protocol":m.PROTOCOL,"version":m.VERSION,"tools":m.TOOL_SPECS,',
    '"has_url_fn":callable(url_fn),"has_cls_fn":callable(cls_fn),',
    '"bad_urls":{u:bool(url_fn(u)) for u in bad} if callable(url_fn) else {},',
    '"good_urls":{u:bool(url_fn(u)) for u in good} if callable(url_fn) else {},',
    '"dcmds":{c:cls_fn(c) for c in dcmd} if callable(cls_fn) else {}',
    '}))',
  ].join('\n');
  const d = JSON.parse(execFileSync(
    'python3',
    ['-B', '-c', py, fp, JSON.stringify(VS_BAD_URLS), JSON.stringify(VS_GOOD_URLS), JSON.stringify(VS_DANGEROUS_CMDS)],
    { encoding: 'utf8' },
  ));
  const tools = {};
  for (const t of d.tools || []) {
    tools[t.name] = {
      readOnly: t.readOnly, destructive: t.destructive,
      params: srt(Object.keys(t.inputSchema?.properties || {})),
      required: srt(t.inputSchema?.required || []),
    };
  }
  return {
    protocol: d.protocol, version: d.version, tools,
    hasUrlFn: d.has_url_fn, hasClsFn: d.has_cls_fn,
    badUrls: d.bad_urls || {}, goodUrls: d.good_urls || {}, dcmds: d.dcmds || {},
  };
}

function normUserTool(name, s) {
  if (!s || typeof s !== 'object') return null;
  const hasTier = typeof s.readOnly === 'boolean' || typeof s.ro === 'boolean' || typeof s.tier === 'string';
  ok(hasTier, `userscript tool ${name} missing readOnly/destructive`);
  const readOnly = typeof s.readOnly === 'boolean' ? s.readOnly : typeof s.ro === 'boolean' ? s.ro : s.tier === 'readOnly';
  const destructive = typeof s.destructive === 'boolean' ? s.destructive : typeof s.dest === 'boolean' ? s.dest : s.tier === 'destructive';
  const list = Array.isArray(s.params) ? s.params : Array.isArray(s.args) ? s.args : null;
  const obj = s.inputSchema?.properties || (!Array.isArray(s.params) && s.params) || (!Array.isArray(s.args) && s.args) || s.properties || s.props;
  let params = [], required = [];
  if (list) {
    for (const x of list) {
      if (typeof x === 'string') {
        const opt = x.endsWith('?'), k = opt ? x.slice(0, -1) : x;
        params.push(k); if (!opt) required.push(k);
      } else if (x?.name) { params.push(x.name); if (x.required) required.push(x.name); }
    }
    if (Array.isArray(s.required || s.req)) required = s.required || s.req;
  } else if (obj && typeof obj === 'object') {
    params = Object.keys(obj);
    const rq = s.inputSchema?.required || s.required || s.req;
    required = Array.isArray(rq) ? rq : params.filter((k) => (typeof obj[k] === 'string' ? !obj[k].endsWith('?') : obj[k]?.required === true));
  }
  return { readOnly, destructive, params: srt(params), required: srt(required) };
}

function loadUserscript(fp, src) {
  const ctx = vm.createContext({
    __POCKET_MCP_EXPORT__: true, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout, atob, btoa,
    fetch: () => Promise.reject(new Error('offline')), GM_getValue: (_k, d) => d, GM_setValue: () => {},
  });
  ctx.globalThis = ctx;
  try { vm.runInContext(src, ctx, { filename: fp }); } catch (e) { fails.push(`userscript vm error: ${e.message}`); return { core: {}, protocol: null, tools: {} }; }
  const core = ctx.__POCKET_MCP_V5__ || ctx.__POCKET_MCP_V4__ || ctx.__POCKET_MCP_V3__ || ctx.__POCKET_MCP_V2__ || ctx.__POCKET_MCP_CORE__ || ctx.POCKET_MCP_CORE || ctx;
  const td = core.TOOL_DEF;
  ok(td && typeof td === 'object', 'userscript did not export TOOL_DEF');
  const ents = Array.isArray(td) ? td.map((x) => [x?.name, x]) : td ? Object.entries(td) : [];
  const tools = {};
  for (const [k, v] of ents) if (k) tools[k] = normUserTool(k, v);
  return { core, protocol: core.PROTOCOL ?? core.protocol ?? ctx.PROTOCOL, tools };
}

function checkInnerHtml(src, label) {
  let inFn = false, depth = 0, total = 0;
  src.split(/\r?\n/).forEach((ln, i) => {
    const start = /\bfunction\s+setHtml\s*\(|\b(?:const|let|var)\s+setHtml\s*=/.test(ln);
    const hits = ln.match(/\.innerHTML\s*\+?=(?!=)/g);
    if (hits) {
      total += hits.length;
      if (!start && !inFn) fails.push(`${label}:${i + 1} disallowed .innerHTML=`);
    }
    const delta = (ln.match(/\{/g) || []).length - (ln.match(/\}/g) || []).length;
    if (start) { depth = delta; inFn = depth > 0; }
    else if (inFn) { depth += delta; if (depth <= 0) inFn = false; }
  });
  ok(total === 1, `${label} expected exactly 1 .innerHTML= assignment (in setHtml), found ${total}`);
}

function checkNoClosingScript(src, label) {
  src.split(/\r?\n/).forEach((ln, i) => {
    if (/<\/script(?=[\s/>]|$)/i.test(ln)) fails.push(`${label}:${i + 1} contains literal </script>`);
  });
}

function checkNoSelfRecursiveHelpers(uSrc, lbl) {
  const pats = [
    /(?<![\w$.])([A-Za-z_$][\w$]*)\s*=\s*\([^)]*\)\s*=>\s*\1\(/g,
    /(?<![\w$.])([A-Za-z_$][\w$]*)\s*=\s*[A-Za-z_$][\w$]*\s*=>\s*\1\(/g,
    /\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{\s*(?:return\s+)?\1\(/g,
  ];
  for (const re of pats) {
    for (const m of uSrc.matchAll(re)) {
      const ln = uSrc.slice(0, m.index).split(/\r?\n/).length;
      fails.push(`${lbl}:${ln} self-recursive helper: ${m[1]}`);
    }
  }
}

function checkNoRawControlBytes(uSrc, lbl) {
  let ln = 1, col = 0, hits = 0;
  for (let i = 0; i < uSrc.length; i++) {
    const c = uSrc.charCodeAt(i);
    if (c === 0x0a) { ln++; col = 0; continue; }
    col++;
    if (c < 0x20 && c !== 0x09 && c !== 0x0d) {
      fails.push(`${lbl}:${ln}:${col} raw control byte 0x${c.toString(16).padStart(2, '0')}`);
      if (++hits >= 10) break;
    }
  }
}

const srvP = path.join(root, 'server/pocket_mcp_server.py');
const shP = path.join(root, 'server/install_termux.sh');
const rmP = path.join(root, 'README.md');
const licP = path.join(root, 'LICENSE');
const usP = fs.existsSync(path.join(root, 'pocket-mcp-g.user.js'))
  ? path.join(root, 'pocket-mcp-g.user.js') : path.join(root, 'userscript/pocket-mcp-g.user.js');

const sz = {
  srv: checkSize(srvP, 'server/pocket_mcp_server.py', LIM.srv),
  sh: checkSize(shP, 'server/install_termux.sh', LIM.sh),
  rm: checkSize(rmP, 'README.md', LIM.readme, true),
};

if (sz.sh !== null) checkLic(fs.readFileSync(shP, 'utf8'), 'server/install_termux.sh');
if (sz.rm !== null) checkLic(fs.readFileSync(rmP, 'utf8'), 'README.md');
if (fs.existsSync(licP)) checkLic(fs.readFileSync(licP, 'utf8'), 'LICENSE');

let srv = null;
if (sz.srv !== null) {
  const sSrc = fs.readFileSync(srvP, 'utf8');
  ok(!/Access-Control-Allow-Origin.*\*/.test(sSrc), 'server has wildcard Access-Control-Allow-Origin');
  ok(!/\/v2\/pair\/exchange\?/.test(sSrc), 'server must not pass pairing code in URL query');
  checkNoRawControlBytes(sSrc, 'server/pocket_mcp_server.py');
  checkLic(sSrc, 'server/pocket_mcp_server.py');
  srv = loadServer(srvP);
  ok(srv.protocol === PROTO, `server protocol ${srv.protocol} !== ${PROTO}`);
  ok(srv.version === '5.0.0', `server version ${srv.version} !== 5.0.0`);
  ok(srv.hasUrlFn, 'server missing is_safe_vscreen_url');
  ok(srv.hasClsFn, 'server missing classify_vscreen_cmd');
  for (const u of VS_BAD_URLS) ok(srv.badUrls[u] === false, `server is_safe_vscreen_url must reject ${u}`);
  for (const u of VS_GOOD_URLS) ok(srv.goodUrls[u] === true, `server is_safe_vscreen_url must allow ${u}`);
  for (const c of VS_DANGEROUS_CMDS) ok(srv.dcmds[c] === 'destructive', `server classify_vscreen_cmd(${c}) !== destructive`);
  const sNames = srt(Object.keys(srv.tools));
  ok(sNames.length === N_TOOLS, `server tool count ${sNames.length} !== ${N_TOOLS}`);
  for (const n of sNames) {
    const t = srv.tools[n];
    ok(SNAKE.test(n), `server tool not snake_case: ${n}`);
    ok(typeof t.readOnly === 'boolean' && typeof t.destructive === 'boolean', `${n} invalid tier`);
    if (MUST_DESTRUCTIVE.has(n)) ok(t.destructive === true, `server tool ${n} must be destructive`);
    t.params.forEach((p) => ok(SNAKE.test(p), `server param not snake_case: ${n}.${p}`));
    t.required.forEach((r) => ok(t.params.includes(r), `server required missing prop: ${n}.${r}`));
  }
}

let pB = null, pVsB = null, rB = null;
if (!serverOnly) {
  const lbl = path.relative(root, usP);
  sz.us = checkSize(usP, lbl, LIM.us);
  if (sz.us !== null && srv) {
    const uSrc = fs.readFileSync(usP, 'utf8');
    checkInnerHtml(uSrc, lbl);
    checkNoClosingScript(uSrc, lbl);
    checkNoSelfRecursiveHelpers(uSrc, lbl);
    checkNoRawControlBytes(uSrc, lbl);
    checkLic(uSrc, lbl);
    const us = loadUserscript(usP, uSrc);
    ok(us.protocol === PROTO, `userscript protocol ${us.protocol} !== ${PROTO}`);
    const sN = srt(Object.keys(srv.tools)), uN = srt(Object.keys(us.tools));
    ok(eq(sN, uN), `tool mismatch: server=[${sN}] us=[${uN}]`);
    for (const n of sN) {
      const st = srv.tools[n], ut = us.tools[n];
      if (!ut) continue;
      ok(SNAKE.test(n), `us tool not snake_case: ${n}`);
      ok(eq(st.params, ut.params), `${n} params mismatch: [${st.params}] vs [${ut.params}]`);
      ok(eq(st.required, ut.required), `${n} required mismatch: [${st.required}] vs [${ut.required}]`);
      ok(st.readOnly === ut.readOnly && st.destructive === ut.destructive, `${n} tier mismatch`);
      ut.params.forEach((p) => ok(SNAKE.test(p), `us param not snake_case: ${n}.${p}`));
      if (ut.destructive || MUST_DESTRUCTIVE.has(n)) {
        ok(ut.destructive === true, `us tool ${n} must be destructive`);
        ok(
          typeof us.core.shouldAutoRun === 'function' && us.core.shouldAutoRun(n, DEST_CFG) === false,
          `destructive tool ${n} must not auto-run`,
        );
      }
    }
    for (const cmd of VS_DANGEROUS_CMDS) {
      ok(
        typeof us.core.shouldAutoRun === 'function' && us.core.shouldAutoRun('phone_vscreen', DEST_CFG, { cmd }) === false,
        `phone_vscreen dangerous cmd "${cmd}" must not auto-run`,
      );
    }
    const isSafe = us.core.isSafeVScreenUrl || us.core.is_safe_vscreen_url;
    ok(typeof isSafe === 'function', 'userscript missing isSafeVScreenUrl');
    if (typeof isSafe === 'function') {
      for (const u of VS_BAD_URLS) ok(isSafe(u) === false, `us isSafeVScreenUrl must reject ${u}`);
      for (const u of VS_GOOD_URLS) ok(isSafe(u) === true, `us isSafeVScreenUrl must allow ${u}`);
    }
    const bp = us.core.buildPrompt || us.core.buildSystemPrompt;
    const br = us.core.buildRemind || us.core.buildRemindPrompt;
    ok(typeof bp === 'function', 'missing buildPrompt');
    ok(typeof br === 'function', 'missing buildRemind');
    if (typeof bp === 'function') {
      pB = Buffer.byteLength(String(bp('browser', 'B')), 'utf8');
      ok(pB <= LIM.prompt, `buildPrompt(browser) ${pB}B > ${LIM.prompt}B`);
      pVsB = Buffer.byteLength(String(bp('browser+vscreen', 'B')), 'utf8');
      ok(pVsB <= LIM.promptVs, `buildPrompt(browser+vscreen) ${pVsB}B > ${LIM.promptVs}B`);
    }
    if (typeof br === 'function') {
      rB = Buffer.byteLength(String(br()), 'utf8');
      ok(rB <= LIM.remind, `buildRemind ${rB}B > ${LIM.remind}B`);
    }
  }
}

if (fails.length) { fails.forEach((f) => console.error(`[FAIL] ${f}`)); process.exit(1); }
const info = [`tools=${N_TOOLS}`, `protocol=${PROTO}`, `server=${sz.srv}B`, `installer=${sz.sh}B`];
if (sz.us != null) info.push(`userscript=${sz.us}B`);
if (sz.rm != null) info.push(`readme=${sz.rm}B`);
if (pB != null) info.push(`prompt=${pB}B`);
if (pVsB != null) info.push(`promptVs=${pVsB}B`);
if (rB != null) info.push(`remind=${rB}B`);
console.log(`[OK]${serverOnly ? ' (server-only)' : ''} ${info.join(' ')}`);
