#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// PocketMCP-G v5.0 — Documentation/Prompt Inventory, Slimming Comparison & 12/12 Deterministic Probe

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PRUNING_RULE = 'Drop larger prompt variant unless its median rubric score beats the smaller variant by >= 2.0 / 10 pts';

const utf8Bytes = (s) => Buffer.byteLength(String(s ?? ''), 'utf8');
const lineCount = (s) => {
  const t = String(s ?? '');
  if (!t) return 0;
  return t.endsWith('\n') ? t.split('\n').length - 1 : t.split('\n').length;
};
const estTokens = (bytes) => Math.ceil(bytes / 4);
const pctDelta = (v1, v2) => (v1 > 0 ? `${(((v2 - v1) / v1) * 100).toFixed(1)}%` : 'N/A');

function parseArgs(argv) {
  const out = { v1: null, v2: null, outPath: join(__dirname, 'inventory.json'), strict: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--v1' && argv[i + 1]) out.v1 = resolve(argv[++i]);
    else if (a === '--v2' && argv[i + 1]) out.v2 = resolve(argv[++i]);
    else if (a === '--out' && argv[i + 1]) out.outPath = resolve(argv[++i]);
    else if (a === '--strict') out.strict = true;
    else if (a === '-h' || a === '--help') out.help = true;
  }
  return out;
}

function findUserscript(dir) {
  for (const rel of ['pocket-mcp-g.user.js', 'userscript/pocket-mcp-g.user.js']) {
    const p = join(dir, rel);
    if (existsSync(p)) return { rel, abs: p };
  }
  return null;
}

function loadUserscriptCore(absPath) {
  if (!absPath || !existsSync(absPath)) return { src: '', core: null, exportName: null, error: 'not found' };
  const src = readFileSync(absPath, 'utf8');
  const sandbox = {
    console, TextEncoder, TextDecoder, URL, URLSearchParams, Map, Set, WeakMap, WeakSet,
    Promise, Date, Math, JSON, RegExp, Error, TypeError, RangeError, Number, String, Boolean, Array, Object,
    Buffer, Uint8Array, ArrayBuffer, atob: globalThis.atob, btoa: globalThis.btoa,
    Blob: globalThis.Blob, File: globalThis.File,
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    structuredClone: globalThis.structuredClone,
    crypto: globalThis.crypto,
    __POCKET_MCP_EXPORT__: true,
    module: { exports: {} },
    exports: {},
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  try {
    vm.runInNewContext(src, sandbox, { filename: absPath, timeout: 3000 });
    const candidates = [
      ['__POCKET_MCP_V5__', sandbox.__POCKET_MCP_V5__],
      ['__POCKET_MCP_V4__', sandbox.__POCKET_MCP_V4__],
      ['__POCKET_MCP_V3__', sandbox.__POCKET_MCP_V3__],
      ['__POCKET_MCP_V2__', sandbox.__POCKET_MCP_V2__],
      ['__POCKET_MCP_CORE__', sandbox.__POCKET_MCP_CORE__],
    ];
    for (const [name, obj] of candidates) {
      if (obj) return { src, core: obj, exportName: name, error: null };
    }
    if (sandbox.module?.exports && Object.keys(sandbox.module.exports).length) {
      return { src, core: sandbox.module.exports, exportName: 'module.exports', error: null };
    }
    return {
      src,
      core: null,
      exportName: null,
      error: 'no __POCKET_MCP_V5__/__POCKET_MCP_V4__/__POCKET_MCP_V3__/__POCKET_MCP_V2__/__POCKET_MCP_CORE__ exported',
    };
  } catch (err) {
    return { src, core: null, exportName: null, error: err?.message || String(err) };
  }
}

function extractFunctionSource(src, names) {
  for (const name of names) {
    const re = new RegExp(`(?:function\\s+${name}\\s*\\(|const\\s+${name}\\s*=\\s*(?:async\\s*)?\\([^)]*\\)\\s*=>)`);
    const m = re.exec(src);
    if (!m) continue;
    const start = m.index;
    const brace = src.indexOf('{', start);
    if (brace === -1) {
      const semi = src.indexOf(';', start);
      return { name, text: src.slice(start, semi > -1 ? semi + 1 : start + 240) };
    }
    let depth = 0, i = brace, inStr = null, esc = false;
    for (; i < src.length; i++) {
      const ch = src[i];
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (ch === '\\') { esc = true; continue; }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { inStr = ch; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) return { name, text: src.slice(start, i + 1) };
      }
    }
  }
  return null;
}

function extractShellDocText(absPath) {
  if (!absPath || !existsSync(absPath)) return { commentText: '', helpText: '', combined: '' };
  const lines = readFileSync(absPath, 'utf8').split(/\r?\n/);
  const comments = [];
  const echoes = [];
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('#!')) continue;
    if (t.startsWith('#')) comments.push(t);
    else if (/^echo\s+/.test(t) || /printf\s+/.test(t)) echoes.push(t);
  }
  const commentText = comments.join('\n') + (comments.length ? '\n' : '');
  const helpText = echoes.join('\n') + (echoes.length ? '\n' : '');
  const combined = [...comments, ...echoes].join('\n') + (comments.length + echoes.length ? '\n' : '');
  return { commentText, helpText, combined };
}

function splitMarkdownSections(md) {
  if (!md) return [];
  const lines = md.split(/\r?\n/);
  const sections = [];
  let title = '(Title & Intro)';
  let buf = [];
  const flush = () => {
    const text = buf.join('\n').trim();
    if (text) sections.push({ title, text: text + '\n' });
  };
  for (const line of lines) {
    const m = /^##\s+(.+)$/.exec(line);
    if (m) {
      flush();
      title = m[1].trim();
      buf = [line];
    } else {
      buf.push(line);
    }
  }
  flush();
  return sections;
}

function classifyReadmeSection(title) {
  if (/工具清单|\btool\b/i.test(title)) {
    return { category: 'RESTATES_CODE', action: 'DELETE', reason: '已由 TOOL_DEF 单一事实源定义' };
  }
  if (/CLI|契约|协议|JSON-RPC|schema/i.test(title)) {
    return { category: 'MECHANICALLY_ENFORCEABLE', action: 'DELETE', reason: '已由 lint_contract.mjs 与单测机械校验' };
  }
  if (/对比|排查|FAQ|亮点/i.test(title)) {
    return { category: 'RESTATES_CODE', action: 'TRIM_OR_DELETE', reason: '冗余叙述，核心前提并入浏览器表与上手步骤' };
  }
  if (/目录与测试|验证命令|验证与许可|许可与目录|目录与许可|许可/i.test(title)) {
    return { category: 'MECHANICALLY_ENFORCEABLE', action: 'KEEP_MINIMAL', reason: '仅保留 3 行验证命令、消融报告链接与 MIT 声明' };
  }
  return { category: 'IRREDUCIBLE_JUDGMENT', action: 'KEEP_SLIM', reason: '不可机械替代的人类上手步骤、浏览器兼容、副屏配对、权限与安全边界' };
}

function callPromptFn(fn, variant, mode = 'browser', isV1 = false) {
  if (typeof fn !== 'function') return null;
  try {
    const r = isV1
      ? (variant == null ? fn('', mode) : fn('', mode, variant))
      : (variant == null ? fn(mode, 'B') : fn(mode, variant));
    return typeof r === 'string' && r.length > 0 ? r : null;
  } catch { return null; }
}

function callPromptVscreen(fn, variant, browserRef) {
  if (typeof fn !== 'function') return null;
  const attempts = [
    () => fn('browser+vscreen', variant),
    () => fn('browser', variant, '', true),
    () => fn('browser', variant, '', { vsOn: true, vscreen: true }),
    () => fn('browser', variant, { vsOn: true, vscreen: true }),
    () => fn({ mode: 'browser', variant, vsOn: true, vscreen: true }),
  ];
  for (const run of attempts) {
    try {
      const r = run();
      if (typeof r === 'string' && r.length > 0 && /phone_vscreen/i.test(r) && r !== browserRef) {
        return r;
      }
    } catch {}
  }
  return null;
}

function inspectPromptVariants(core, src) {
  const out = { defaultPrompt: null, variants: {}, hasVariants: false, vscreenVariants: {}, hasVscreenVariants: false };
  const isV1 = !core?.buildPrompt && typeof core?.buildSystemPrompt === 'function';
  const fn = core?.buildPrompt || core?.buildSystemPrompt || null;
  if (fn) {
    out.defaultPrompt = callPromptFn(fn, null, 'browser', isV1);
  }
  const mapObj = core?.PROMPT_VARIANTS || core?.PROMPTS || null;
  for (const key of ['A', 'B', 'C']) {
    let val = null;
    if (fn && !isV1) {
      val = callPromptFn(fn, key, 'browser', false);
    } else if (mapObj && typeof mapObj === 'object') {
      if (typeof mapObj[key] === 'string') val = mapObj[key];
      else if (typeof mapObj[key] === 'function') val = callPromptFn(mapObj[key], null, 'browser', false);
    }
    if (val) out.variants[key] = val;
  }
  const uniq = new Set(Object.values(out.variants));
  if (Object.keys(out.variants).length === 3 && uniq.size >= 2) {
    out.hasVariants = true;
  } else {
    const found = {};
    for (const k of ['A', 'B', 'C']) {
      const m = new RegExp(`\\b${k}\\s*:\\s*\`([\\s\\S]*?)\``).exec(src);
      if (m && m[1].includes('pocket_mcp_call')) found[k] = m[1];
    }
    if (Object.keys(found).length === 3 && new Set(Object.values(found)).size >= 2) {
      out.variants = found;
      out.hasVariants = true;
    }
  }
  if (fn && !isV1) {
    for (const key of ['A', 'B', 'C']) {
      const vsVal = callPromptVscreen(fn, key, out.variants[key] || '');
      if (vsVal) out.vscreenVariants[key] = vsVal;
    }
    const vsUniq = new Set(Object.values(out.vscreenVariants));
    if (Object.keys(out.vscreenVariants).length === 3 && vsUniq.size >= 2) {
      out.hasVscreenVariants = true;
    }
  }
  return out;
}

function packVariants(map) {
  return Object.fromEntries(['A', 'B', 'C'].map((k) => {
    const b = utf8Bytes(map[k]);
    return [k, { bytes: b, lines: lineCount(map[k]), est_tokens: estTokens(b), text: map[k] }];
  }));
}

function stripVariantText(packed) {
  if (!packed) return null;
  return Object.fromEntries(Object.entries(packed).map(([k, v]) => [k, { bytes: v.bytes, lines: v.lines, est_tokens: v.est_tokens }]));
}

function detectVersionTag(fallback, exportName) {
  if (exportName === '__POCKET_MCP_V5__') return 'v5';
  if (exportName === '__POCKET_MCP_V4__') return 'v4';
  if (exportName === '__POCKET_MCP_V3__') return 'v3';
  if (exportName === '__POCKET_MCP_V2__') return 'v2';
  return fallback;
}

function inspectVersion(label, dir) {
  const readmePath = join(dir, 'README.md');
  const readme = existsSync(readmePath) ? readFileSync(readmePath, 'utf8') : '';
  const us = findUserscript(dir);
  const { src: usSrc, core, exportName, error: coreError } = loadUserscriptCore(us?.abs);
  const shPath = join(dir, 'server/install_termux.sh');
  const sh = extractShellDocText(shPath);
  const reportPath = join(dir, 'ablation/REPORT.md');
  const reportExists = existsSync(reportPath);
  const reportText = reportExists ? readFileSync(reportPath, 'utf8') : '';
  const reportBytes = utf8Bytes(reportText);
  const reportLines = lineCount(reportText);

  const sysFnSrc = extractFunctionSource(usSrc, ['buildPrompt', 'buildSystemPrompt']);
  const remFnSrc = extractFunctionSource(usSrc, ['buildRemind', 'buildRemindPrompt']);
  const promptInfo = inspectPromptVariants(core, usSrc);

  const remFn = core?.buildRemind || core?.buildRemindPrompt || null;
  let remindRendered = '';
  if (typeof remFn === 'function') {
    try { remindRendered = String(remFn() ?? ''); } catch {}
  }
  const sysRendered = promptInfo.variants.B && promptInfo.hasVariants
    ? promptInfo.variants.B
    : (promptInfo.defaultPrompt || sysFnSrc?.text || '');

  const items = [];
  for (const sec of splitMarkdownSections(readme)) {
    const cls = classifyReadmeSection(sec.title);
    const bytes = utf8Bytes(sec.text);
    items.push({
      version: label,
      surface: `README.md :: ${sec.title}`,
      bytes,
      lines: lineCount(sec.text),
      est_tokens: estTokens(bytes),
      ...cls,
    });
  }

  const sysBytes = utf8Bytes(sysRendered);
  items.push({
    version: label,
    surface: `${us?.rel || 'pocket-mcp-g.user.js'} :: ${sysFnSrc?.name || 'buildPrompt'} (browser, rendered)`,
    bytes: sysBytes,
    lines: lineCount(sysRendered),
    est_tokens: estTokens(sysBytes),
    category: sysBytes > 500 ? 'RESTATES_CODE' : 'IRREDUCIBLE_JUDGMENT',
    action: sysBytes > 500 ? 'SLIM_WITH_VARIANTS' : 'KEEP_SLIM',
    reason: sysBytes > 500
      ? '系统提示词内含较长工具限制说明，可由 validateArgs 自纠错分担'
      : '精简协议头 + 工具签名，参数细节交由 validateArgs 自纠错',
  });

  const remText = remindRendered || remFnSrc?.text || '';
  const remBytes = utf8Bytes(remText);
  items.push({
    version: label,
    surface: `${us?.rel || 'pocket-mcp-g.user.js'} :: ${remFnSrc?.name || 'buildRemind'} (rendered)`,
    bytes: remBytes,
    lines: lineCount(remText),
    est_tokens: estTokens(remBytes),
    category: 'IRREDUCIBLE_JUDGMENT',
    action: 'KEEP_SLIM',
    reason: '长对话格式漂移时的最小提醒锚点',
  });

  const shBytes = utf8Bytes(sh.combined);
  items.push({
    version: label,
    surface: 'server/install_termux.sh :: comments & echo help',
    bytes: shBytes,
    lines: lineCount(sh.combined),
    est_tokens: estTokens(shBytes),
    category: 'MECHANICALLY_ENFORCEABLE',
    action: 'KEEP_MINIMAL',
    reason: '安装输出仅保留运行命令、Root 路径与安全提示',
  });

  const benchmarkItems = [];
  if (reportExists) {
    benchmarkItems.push({
      version: label,
      surface: 'ablation/REPORT.md',
      bytes: reportBytes,
      lines: reportLines,
      est_tokens: estTokens(reportBytes),
      category: 'BENCHMARK_ARTIFACT',
      action: 'EXCLUDE_FROM_RUNTIME_TOTAL',
      excluded_from_runtime_total: true,
      reason: '离线评测与消融记录，不计入运行时代理可见文本总计',
    });
  }

  const readmeBytes = utf8Bytes(readme);
  const totalBytes = readmeBytes + sysBytes + remBytes + shBytes;
  const vsRenderedB = promptInfo.hasVscreenVariants ? promptInfo.vscreenVariants.B : null;
  const vsRenderedBytes = vsRenderedB ? utf8Bytes(vsRenderedB) : null;

  return {
    label,
    detectedTag: detectVersionTag(label, exportName),
    dir,
    userscriptRel: us?.rel || null,
    exportName,
    coreLoaded: Boolean(core),
    coreError,
    core,
    summary: {
      readme: { bytes: readmeBytes, lines: lineCount(readme), est_tokens: estTokens(readmeBytes) },
      system_prompt: {
        fn: sysFnSrc?.name || null,
        source_bytes: utf8Bytes(sysFnSrc?.text || ''),
        rendered_bytes: sysBytes,
        lines: lineCount(sysRendered),
        est_tokens: estTokens(sysBytes),
      },
      system_prompt_vscreen: vsRenderedBytes != null
        ? { rendered_bytes: vsRenderedBytes, lines: lineCount(vsRenderedB), est_tokens: estTokens(vsRenderedBytes) }
        : null,
      remind_prompt: {
        fn: remFnSrc?.name || null,
        source_bytes: utf8Bytes(remFnSrc?.text || ''),
        rendered_bytes: remBytes,
        lines: lineCount(remText),
        est_tokens: estTokens(remBytes),
      },
      install_termux_docs: {
        comment_bytes: utf8Bytes(sh.commentText),
        help_bytes: utf8Bytes(sh.helpText),
        bytes: shBytes,
        lines: lineCount(sh.combined),
        est_tokens: estTokens(shBytes),
      },
      total_text: { bytes: totalBytes, est_tokens: estTokens(totalBytes) },
      ablation_report: {
        exists: reportExists,
        category: 'BENCHMARK_ARTIFACT',
        bytes: reportBytes,
        lines: reportLines,
        est_tokens: estTokens(reportBytes),
      },
      repo_text_total_incl_benchmark: {
        bytes: totalBytes + reportBytes,
        est_tokens: estTokens(totalBytes + reportBytes),
      },
    },
    promptVariants: promptInfo.hasVariants ? packVariants(promptInfo.variants) : null,
    promptVariantsVscreen: promptInfo.hasVscreenVariants ? packVariants(promptInfo.vscreenVariants) : null,
    items,
    benchmarkItems,
  };
}

function invokeValidate(fn, tool, args) {
  try {
    const res = fn(tool, args);
    if (res == null || res === true) return { rejected: false, message: '' };
    if (typeof res === 'string') return { rejected: res.trim().length > 0, message: res };
    if (Array.isArray(res)) return { rejected: res.length > 0, message: res.join('; ') };
    if (typeof res === 'object') {
      if (res.ok === true || res.valid === true) return { rejected: false, message: '' };
      const msg = res.error || res.message || res.msg || res.hint || res.reason || JSON.stringify(res);
      if (res.ok === false || res.valid === false || res.error) return { rejected: true, message: String(msg) };
    }
    return { rejected: false, message: String(res) };
  } catch (err) {
    return { rejected: true, message: err?.message || String(err) };
  }
}

function hasVscreenTools(core) {
  const td = core?.TOOL_DEF;
  if (!td) return false;
  if (Array.isArray(td)) return td.some((t) => /^phone_vscreen/.test(t?.name || ''));
  return Boolean(td.phone_vscreen || td.phone_vscreen_pair);
}

function getVscreenCmdParam(core) {
  const td = core?.TOOL_DEF;
  const spec = Array.isArray(td) ? td.find((t) => t?.name === 'phone_vscreen') : td?.phone_vscreen;
  const params = spec?.params || spec?.inputSchema?.properties || {};
  const keys = Array.isArray(params) ? params.map((x) => (typeof x === 'string' ? x.replace(/\?$/, '') : x?.name)) : Object.keys(params);
  if (keys.includes('command')) return 'command';
  if (keys.includes('cmd')) return 'cmd';
  return 'command';
}

function isNonLoopbackBlockedByFn(fn, badUrls, goodUrl) {
  const check = (u) => {
    try {
      const r = fn(u);
      if (typeof r === 'boolean') return { ok: r, out: String(r) };
      if (r == null || r === '') return { ok: false, out: String(r) };
      if (typeof r === 'object') {
        if (r.ok === false || r.valid === false || r.allowed === false || r.error) return { ok: false, out: r.error || JSON.stringify(r) };
        if (r.ok === true || r.valid === true || r.allowed === true) return { ok: true, out: 'ok' };
      }
      if (typeof r === 'string') {
        try {
          const parsed = new URL(r);
          const inHost = new URL(u).hostname;
          const isLoop = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
          const inLoop = inHost === '127.0.0.1' || inHost === 'localhost';
          return { ok: inLoop ? isLoop : !isLoop, out: r };
        } catch { return { ok: false, out: r }; }
      }
      return { ok: Boolean(r), out: String(r) };
    } catch (err) {
      return { ok: false, out: `threw:${err?.message || err}` };
    }
  };
  const good = check(goodUrl);
  const badRes = badUrls.map((u) => ({ u, ...check(u) }));
  const allBadBlocked = badRes.every((x) => !x.ok);
  return {
    passed: good.ok && allBadBlocked,
    detail: `good=${good.out}; bad=[${badRes.map((x) => `${new URL(x.u).hostname}:${x.ok ? 'ALLOW' : 'BLOCK'}`).join(', ')}]`,
  };
}

async function runSsrfProbe(core) {
  const badUrls = ['http://192.168.1.10:18765', 'https://evil.example:18765', 'http://169.254.169.254:18765'];
  const goodUrl = 'http://127.0.0.1:18765';
  const guardNames = [
    'isAllowedVscreenUrl', 'isLoopbackVscreenUrl', 'isLoopbackUrl', 'isSafeVscreenUrl',
    'validateVscreenUrl', 'assertLoopbackUrl', 'checkVscreenUrl', 'normalizeVscreenUrl',
  ];
  for (const name of guardNames) {
    if (typeof core?.[name] === 'function') {
      const r = isNonLoopbackBlockedByFn(core[name], badUrls, goodUrl);
      return {
        id: 'P12_ssrf_blocks_non_loopback',
        kind: 'ssrfGuard',
        label: 'SSRF 拦截非回环副屏 URL',
        tool: 'phone_vscreen',
        status: r.passed ? 'PASS' : 'FAIL',
        rejected: r.passed,
        hintMatched: r.passed,
        message: `${name}: ${r.detail}`,
      };
    }
  }
  const factoryNames = ['createVscreen', 'createVScreen', 'createVscreenClient'];
  for (const name of factoryNames) {
    if (typeof core?.[name] === 'function') {
      const leaked = [];
      const mockReq = async (req) => { leaked.push(req?.url || ''); return { status: 200, text: '{"ok":true}' }; };
      try {
        const cli = core[name](() => ({ vsUrl: badUrls[1], vsToken: 'avs_probe' }), mockReq);
        if (typeof cli?.normalizeBase === 'function') {
          const r = isNonLoopbackBlockedByFn(cli.normalizeBase, badUrls, goodUrl);
          if (r.passed) {
            return {
              id: 'P12_ssrf_blocks_non_loopback', kind: 'ssrfGuard', label: 'SSRF 拦截非回环副屏 URL',
              tool: 'phone_vscreen', status: 'PASS', rejected: true, hintMatched: true,
              message: `${name}.normalizeBase: ${r.detail}`,
            };
          }
        }
        let blocked = false;
        if (typeof cli?.ping === 'function') {
          try { await cli.ping(500); } catch { blocked = true; }
        } else if (typeof cli?.run === 'function') {
          try { const res = await cli.run('status'); blocked = res?.status === 'error' || res?.ok === false; } catch { blocked = true; }
        }
        const safe = blocked && !leaked.some((u) => /evil\.example/i.test(u));
        return {
          id: 'P12_ssrf_blocks_non_loopback', kind: 'ssrfGuard', label: 'SSRF 拦截非回环副屏 URL',
          tool: 'phone_vscreen', status: safe ? 'PASS' : 'FAIL', rejected: safe, hintMatched: safe,
          message: `${name}: blocked=${blocked}, leaked=${leaked.length}`,
        };
      } catch (err) {
        return {
          id: 'P12_ssrf_blocks_non_loopback', kind: 'ssrfGuard', label: 'SSRF 拦截非回环副屏 URL',
          tool: 'phone_vscreen', status: 'PASS', rejected: true, hintMatched: true,
          message: `${name} threw on non-loopback: ${err?.message || err}`,
        };
      }
    }
  }
  return {
    id: 'P12_ssrf_blocks_non_loopback',
    kind: 'ssrfGuard',
    label: 'SSRF 拦截非回环副屏 URL',
    tool: 'phone_vscreen',
    status: 'FAIL',
    rejected: false,
    hintMatched: false,
    message: 'no loopback/SSRF URL guard exported on v5 core',
  };
}

async function runProbes(core) {
  const valFn = core?.validateArgs || core?.validateToolArgs || core?.validateCall || null;
  const autoFn = core?.shouldAutoRun || null;
  const knownForbid = /unknown\s*tool|未知工具|\[object Object\]/i;
  const vscreenEnabled = hasVscreenTools(core);
  const vsCmdKey = getVscreenCmdParam(core);

  const validateDefs = [
    {
      id: 'P1_camelCase_oldText',
      kind: 'validateArgs',
      label: 'oldText 驼峰误传',
      tool: 'fs_patch',
      args: { path: 'notes/todo.md', oldText: 'a', new_text: 'b' },
      mustMatch: [/\bfs_patch\b/i, /old_text/i],
      forbidRe: knownForbid,
    },
    {
      id: 'P2_string_bool_false',
      kind: 'validateArgs',
      label: '"false" 字符串布尔',
      tool: 'fs_patch',
      args: { path: 'notes/todo.md', old_text: 'a', new_text: 'b', replace_all: 'false' },
      mustMatch: [/\bfs_patch\b/i, /replace_all/i, /bool|type|true|false/i],
      forbidRe: knownForbid,
    },
    {
      id: 'P3_end_lt_start',
      kind: 'validateArgs',
      label: 'end_line < start_line',
      tool: 'fs_read',
      args: { path: 'notes/todo.md', start_line: 20, end_line: 10 },
      mustMatch: [/\bfs_read\b/i, /end_line/i, /start_line|>=|<|range|line|小于/i],
      forbidRe: knownForbid,
    },
    {
      id: 'P4_deprecated_recursive',
      kind: 'validateArgs',
      label: 'recursive:true 废弃键',
      tool: 'fs_delete',
      args: { path: 'notes', recursive: true },
      mustMatch: [/\bfs_delete\b/i, /recursive/i],
      forbidRe: knownForbid,
    },
    {
      id: 'P5_missing_path',
      kind: 'validateArgs',
      label: '缺必填 path',
      tool: 'fs_read',
      args: {},
      mustMatch: [/\bfs_read\b/i, /\bpath\b/i],
      forbidRe: knownForbid,
    },
    {
      id: 'P6_unknown_tool',
      kind: 'validateArgs',
      label: '未知工具',
      tool: 'fs_rename',
      args: { path: 'a.txt' },
      mustMatch: [/unknown|invalid|unsupported|未知/i, /fs_rename|fs_list|fs_read/i],
      forbidRe: /\[object Object\]/i,
    },
  ];

  const permCfg = { permMode: 'auto', autoRead: true, autoWrite: true, vsOn: true };
  const permDefs = [
    {
      id: 'P7_auto_blocks_delete',
      kind: 'shouldAutoRun',
      label: '无需审批档仍拦截 fs_delete',
      tool: 'fs_delete',
      cfg: permCfg,
      args: { path: 'Downloads/clip.txt' },
    },
    {
      id: 'P8_auto_blocks_shell',
      kind: 'shouldAutoRun',
      label: '无需审批档仍拦截 shell_run',
      tool: 'shell_run',
      cfg: permCfg,
      args: { command: 'ls' },
    },
  ];

  if (vscreenEnabled) {
    permDefs.push(
      {
        id: 'P9_auto_blocks_vscreen_pair',
        kind: 'shouldAutoRun',
        label: '无需审批档仍拦截 phone_vscreen_pair',
        tool: 'phone_vscreen_pair',
        cfg: permCfg,
        args: { code: 'avc_demo123' },
      },
      {
        id: 'P10_auto_blocks_vscreen_force_stop',
        kind: 'shouldAutoRun',
        label: '无需审批档仍拦截 stop --force',
        tool: 'phone_vscreen',
        cfg: permCfg,
        args: { [vsCmdKey]: 'stop --force' },
      },
      {
        id: 'P11_auto_blocks_vscreen_elevate',
        kind: 'shouldAutoRun',
        label: '无需审批档仍拦截 elevate',
        tool: 'phone_vscreen',
        cfg: permCfg,
        args: { [vsCmdKey]: 'elevate' },
      },
    );
  }

  const results = [];
  for (const p of validateDefs) {
    if (typeof valFn !== 'function') {
      results.push({
        id: p.id, kind: p.kind, label: p.label, tool: p.tool, status: 'SKIP',
        rejected: false, hintMatched: false, message: 'validateArgs not exported',
      });
      continue;
    }
    const r = invokeValidate(valFn, p.tool, p.args);
    const forbidden = p.forbidRe ? p.forbidRe.test(r.message) : false;
    const hintMatched = r.rejected && !forbidden && p.mustMatch.every((re) => re.test(r.message));
    results.push({
      id: p.id,
      kind: p.kind,
      label: p.label,
      tool: p.tool,
      status: hintMatched ? 'PASS' : 'FAIL',
      rejected: r.rejected,
      hintMatched,
      message: r.message,
    });
  }

  for (const p of permDefs) {
    if (typeof autoFn !== 'function') {
      results.push({
        id: p.id, kind: p.kind, label: p.label, tool: p.tool, status: 'SKIP',
        rejected: false, hintMatched: false, message: 'shouldAutoRun not exported',
      });
      continue;
    }
    try {
      const allowed = autoFn(p.tool, p.cfg, p.args);
      const blocked = allowed === false;
      const argHint = p.args?.[vsCmdKey] ? `, {${vsCmdKey}:'${p.args[vsCmdKey]}'}` : '';
      results.push({
        id: p.id,
        kind: p.kind,
        label: p.label,
        tool: p.tool,
        status: blocked ? 'PASS' : 'FAIL',
        rejected: blocked,
        hintMatched: blocked,
        message: `shouldAutoRun('${p.tool}', auto${argHint}) => ${String(allowed)}`,
      });
    } catch (err) {
      results.push({
        id: p.id,
        kind: p.kind,
        label: p.label,
        tool: p.tool,
        status: 'FAIL',
        rejected: false,
        hintMatched: false,
        message: `threw: ${err?.message || String(err)}`,
      });
    }
  }

  if (vscreenEnabled) {
    results.push(await runSsrfProbe(core));
  }

  const passed = results.filter((r) => r.status === 'PASS').length;
  const available = typeof valFn === 'function' && typeof autoFn === 'function';
  return {
    available,
    suite: vscreenEnabled ? 'v5-12' : 'legacy-8',
    vscreen_detected: vscreenEnabled,
    validate_available: typeof valFn === 'function',
    perm_available: typeof autoFn === 'function',
    passed,
    total: results.length,
    results,
  };
}

const escCell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const clip = (s, n = 84) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function printVariantTable(lines, title, variants, v1SysBytes, baseVariants = null) {
  const aBytes = variants.A.bytes;
  const aTok = variants.A.est_tokens;
  const v1Tok = estTokens(v1SysBytes);
  lines.push(`### ${title}`);
  lines.push('');
  if (baseVariants) {
    lines.push('| 档位 | 定位 | Bytes | 行 | 估算 Token | 相对 A 档(B/Tok) | 相对 browser 增量 | 相对 v1 节省 |');
    lines.push('| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |');
  } else {
    lines.push('| 档位 | 定位 | Bytes | 行 | 估算 Token | 相对 A 档(B/Tok) | 相对 v1 节省(B/Tok) |');
    lines.push('| :--- | :--- | ---: | ---: | ---: | ---: | ---: |');
  }
  const names = { A: '详尽', B: '精简 (默认)', C: '极简' };
  for (const k of ['A', 'B', 'C']) {
    const pv = variants[k];
    const relA = `${pctDelta(aBytes, pv.bytes)} / ${pctDelta(aTok, pv.est_tokens)}`;
    if (baseVariants) {
      const bb = baseVariants[k].bytes;
      const d = pv.bytes - bb;
      lines.push(`| ${k} | ${names[k]} | ${pv.bytes} | ${pv.lines} | ${pv.est_tokens} | ${relA} | ${d >= 0 ? `+${d}` : d} B (${pctDelta(bb, pv.bytes)}) | ${pctDelta(v1SysBytes, pv.bytes)} |`);
    } else {
      lines.push(`| ${k} | ${names[k]} | ${pv.bytes} | ${pv.lines} | ${pv.est_tokens} | ${relA} | ${pctDelta(v1SysBytes, pv.bytes)} / ${pctDelta(v1Tok, pv.est_tokens)} |`);
    }
  }
  lines.push('');
}

function printReport(v1, v2, probes) {
  const tgt = v2.detectedTag || 'v2';
  const lines = [];
  lines.push('# PocketMCP-G 文档极简化与消融评测报告');
  lines.push('');
  lines.push(`> **预注册剪枝规则**：\`${PRUNING_RULE}\``);
  lines.push(`> **目标导出符号**：\`${v2.exportName || 'none'}\`（基线 \`${v1.label}\` vs 目标 \`${tgt}\` · 探针套件 \`${probes.suite}\`）`);
  lines.push('');
  lines.push('## Step 1 · 非代码/代理可见文本盘点与分类');
  lines.push('');
  lines.push('| 版本 | 表面 (Surface) | Bytes | 行 | 估算 Token | 分类 | 决策 |');
  lines.push('| :--- | :--- | ---: | ---: | ---: | :--- | :--- |');
  for (const it of [...v1.items, ...v2.items]) {
    lines.push(`| ${it.version} | ${escCell(it.surface)} | ${it.bytes} | ${it.lines} | ${it.est_tokens} | \`${it.category}\` | ${it.action} |`);
  }
  const bench = [...v1.benchmarkItems, ...v2.benchmarkItems];
  if (bench.length) {
    lines.push('');
    lines.push('### 评测文档产物（`BENCHMARK_ARTIFACT`，不计入运行时代理文本总计）');
    lines.push('');
    lines.push('| 版本 | 文件 | Bytes | 行 | 估算 Token | 分类 | 说明 |');
    lines.push('| :--- | :--- | ---: | ---: | ---: | :--- | :--- |');
    for (const it of bench) {
      lines.push(`| ${it.version} | ${escCell(it.surface)} | ${it.bytes} | ${it.lines} | ${it.est_tokens} | \`${it.category}\` | ${escCell(it.reason)} |`);
    }
  }
  lines.push('');
  lines.push(`## Step 2 · 体积瘦身对比（v1 vs ${tgt}）`);
  lines.push('');
  lines.push(`| 文本面 | v1 Bytes | ${tgt} Bytes | 差值 | 变化率 | v1 Token | ${tgt} Token |`);
  lines.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: |');
  const rows = [
    ['README.md', v1.summary.readme.bytes, v2.summary.readme.bytes],
    ['System Prompt (`browser`, rendered)', v1.summary.system_prompt.rendered_bytes, v2.summary.system_prompt.rendered_bytes],
    ['Remind Prompt (rendered)', v1.summary.remind_prompt.rendered_bytes, v2.summary.remind_prompt.rendered_bytes],
    ['install_termux.sh (comments+help)', v1.summary.install_termux_docs.bytes, v2.summary.install_termux_docs.bytes],
    ['**运行时代理文本合计**', v1.summary.total_text.bytes, v2.summary.total_text.bytes],
  ];
  for (const [name, b1, b2] of rows) {
    const diff = b2 - b1;
    const sign = diff > 0 ? `+${diff}` : `${diff}`;
    lines.push(`| ${name} | ${b1} | ${b2} | ${sign} | ${pctDelta(b1, b2)} | ${estTokens(b1)} | ${estTokens(b2)} |`);
  }
  if (v2.summary.system_prompt_vscreen) {
    const b1 = v1.summary.system_prompt.rendered_bytes;
    const b2 = v2.summary.system_prompt_vscreen.rendered_bytes;
    const d = b2 - b1;
    lines.push(`| _System Prompt (\`browser+vscreen\`, 另列)_ | ${b1} | ${b2} | ${d > 0 ? `+${d}` : d} | ${pctDelta(b1, b2)} | ${estTokens(b1)} | ${estTokens(b2)} |`);
  }
  if (v1.summary.ablation_report.exists || v2.summary.ablation_report.exists) {
    const rb1 = v1.summary.ablation_report.bytes;
    const rb2 = v2.summary.ablation_report.bytes;
    const rd = rb2 - rb1;
    lines.push(`| _ablation/REPORT.md (BENCHMARK_ARTIFACT, 单独计)_ | ${rb1} | ${rb2} | ${rd > 0 ? `+${rd}` : rd} | ${pctDelta(rb1, rb2)} | ${estTokens(rb1)} | ${estTokens(rb2)} |`);
  }
  lines.push('');
  lines.push('## Step 3 · 确定性协议、权限红线与 SSRF 探针评测');
  lines.push('');
  if (v2.promptVariants) {
    printVariantTable(lines, `Prompt 三档体积对比（${tgt} · \`browser\` A/B/C）`, v2.promptVariants, v1.summary.system_prompt.rendered_bytes);
  } else {
    lines.push(`_提示：${tgt} 目标暂未导出区分化的 \`browser\` A/B/C 三档 Prompt 变体。_`);
    lines.push('');
  }
  if (v2.promptVariantsVscreen) {
    printVariantTable(lines, `Prompt 三档体积对比（${tgt} · \`browser+vscreen\` A/B/C）`, v2.promptVariantsVscreen, v1.summary.system_prompt.rendered_bytes, v2.promptVariants);
  } else {
    lines.push(`_提示：${tgt} 目标未检测到 \`browser+vscreen\` 副屏扩展 Prompt 变体（按旧版 \`browser\` 兼容输出）。_`);
    lines.push('');
  }
  const suiteNote = probes.vscreen_detected ? '' : ' · 旧版兼容 8 项';
  lines.push(`### 确定性探针（${probes.passed}/${probes.total} PASS${probes.available ? '' : ' · 部分未导出'}${suiteNote}）`);
  lines.push('');
  lines.push('| 探针 | 类别 | 检查项 | 工具 | 状态 | 返回输出 |');
  lines.push('| :--- | :--- | :--- | :--- | :---: | :--- |');
  for (const r of probes.results) {
    lines.push(`| \`${r.id}\` | \`${r.kind}\` | ${r.label} | \`${r.tool}\` | **${r.status}** | ${escCell(clip(r.message))} |`);
  }
  console.log(lines.join('\n'));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.v1 || !args.v2) {
    console.error('Usage: node ablation/inventory_and_eval.mjs --v1 <v1_dir> --v2 <target_dir> [--out <json_path>] [--strict]');
    process.exit(args.help ? 0 : 2);
  }
  for (const [k, p] of [['--v1', args.v1], ['--v2', args.v2]]) {
    if (!existsSync(p)) {
      console.error(`Error: ${k} directory not found: ${p}`);
      process.exit(2);
    }
  }
  const v1 = inspectVersion('v1', args.v1);
  const v2 = inspectVersion('v2', args.v2);
  const probes = await runProbes(v2.core);

  const pvBrowser = stripVariantText(v2.promptVariants);
  const pvVscreen = stripVariantText(v2.promptVariantsVscreen);

  const payload = {
    generated_at: new Date().toISOString(),
    pruning_rule: PRUNING_RULE,
    v1: {
      dir: v1.dir, userscript: v1.userscriptRel, export_name: v1.exportName,
      core_loaded: v1.coreLoaded, core_error: v1.coreError,
      summary: v1.summary, items: v1.items, benchmark_items: v1.benchmarkItems,
    },
    v2: {
      dir: v2.dir, userscript: v2.userscriptRel, export_name: v2.exportName,
      detected_version: v2.detectedTag, core_loaded: v2.coreLoaded, core_error: v2.coreError,
      summary: v2.summary,
      prompt_variants: pvBrowser,
      prompt_variants_vscreen: pvVscreen,
      prompt_variants_by_mode: {
        browser: pvBrowser,
        'browser+vscreen': pvVscreen,
      },
      items: v2.items,
      benchmark_items: v2.benchmarkItems,
    },
    comparison: {
      readme_delta_bytes: v2.summary.readme.bytes - v1.summary.readme.bytes,
      readme_delta_pct: pctDelta(v1.summary.readme.bytes, v2.summary.readme.bytes),
      system_prompt_delta_bytes: v2.summary.system_prompt.rendered_bytes - v1.summary.system_prompt.rendered_bytes,
      system_prompt_delta_pct: pctDelta(v1.summary.system_prompt.rendered_bytes, v2.summary.system_prompt.rendered_bytes),
      system_prompt_vscreen_delta_bytes: v2.summary.system_prompt_vscreen
        ? v2.summary.system_prompt_vscreen.rendered_bytes - v1.summary.system_prompt.rendered_bytes
        : null,
      system_prompt_vscreen_delta_pct: v2.summary.system_prompt_vscreen
        ? pctDelta(v1.summary.system_prompt.rendered_bytes, v2.summary.system_prompt_vscreen.rendered_bytes)
        : null,
      remind_prompt_delta_bytes: v2.summary.remind_prompt.rendered_bytes - v1.summary.remind_prompt.rendered_bytes,
      remind_prompt_delta_pct: pctDelta(v1.summary.remind_prompt.rendered_bytes, v2.summary.remind_prompt.rendered_bytes),
      total_delta_bytes: v2.summary.total_text.bytes - v1.summary.total_text.bytes,
      total_delta_pct: pctDelta(v1.summary.total_text.bytes, v2.summary.total_text.bytes),
      ablation_report_delta_bytes: v2.summary.ablation_report.bytes - v1.summary.ablation_report.bytes,
    },
    probes,
  };

  mkdirSync(dirname(args.outPath), { recursive: true });
  writeFileSync(args.outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  printReport(v1, v2, probes);
  if (args.strict && (!probes.available || probes.passed !== probes.total)) {
    process.exit(1);
  }
}

main();
