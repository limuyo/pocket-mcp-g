#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// PocketMCP-G v2.0 — Documentation/Prompt Inventory, Slimming Comparison & Deterministic Protocol Probe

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
  if (!absPath || !existsSync(absPath)) return { src: '', core: null, error: 'not found' };
  const src = readFileSync(absPath, 'utf8');
  const sandbox = {
    console, TextEncoder, TextDecoder, URL, URLSearchParams, Map, Set, WeakMap, WeakSet,
    Promise, Date, Math, JSON, RegExp, Error, TypeError, RangeError, Number, String, Boolean, Array, Object,
    Buffer, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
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
    const core = sandbox.__POCKET_MCP_V2__
      || sandbox.__POCKET_MCP_CORE__
      || (sandbox.module?.exports && Object.keys(sandbox.module.exports).length ? sandbox.module.exports : null);
    return { src, core, error: core ? null : 'no __POCKET_MCP_V2__ or __POCKET_MCP_CORE__ exported' };
  } catch (err) {
    return { src, core: null, error: err?.message || String(err) };
  }
}

function extractFunctionSource(src, names) {
  for (const name of names) {
    const re = new RegExp(`(?:function\\s+${name}\\s*\\(|const\\s+${name}\\s*=\\s*(?:async\\s*)?\\([^)]*\\)\\s*=>)`);
    const m = re.exec(src);
    if (!m) continue;
    const start = m.index;
    let brace = src.indexOf('{', start);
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
  if (/工具清单|tool/i.test(title)) {
    return { category: 'RESTATES_CODE', action: 'DELETE', reason: '已由 TOOL_DEF 单一事实源定义' };
  }
  if (/CLI|契约|协议|JSON-RPC|schema/i.test(title)) {
    return { category: 'MECHANICALLY_ENFORCEABLE', action: 'DELETE', reason: '已由 lint_contract.mjs 与单测机械校验' };
  }
  if (/对比|排查|FAQ/i.test(title)) {
    return { category: 'RESTATES_CODE', action: 'TRIM_OR_DELETE', reason: '冗余叙述，核心前提并入浏览器表与上手步骤' };
  }
  if (/目录与测试|验证命令|许可与目录|许可/i.test(title)) {
    return { category: 'MECHANICALLY_ENFORCEABLE', action: 'KEEP_MINIMAL', reason: '仅保留 3 行验证命令与 MIT 声明' };
  }
  return { category: 'IRREDUCIBLE_JUDGMENT', action: 'KEEP_SLIM', reason: '不可机械替代的人类上手步骤、浏览器兼容与安全边界' };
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

function inspectPromptVariants(core, src) {
  const out = { defaultPrompt: null, variants: {}, hasVariants: false };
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
    return out;
  }
  const found = {};
  for (const k of ['A', 'B', 'C']) {
    const m = new RegExp(`\\b${k}\\s*:\\s*\`([\\s\\S]*?)\``).exec(src);
    if (m && m[1].includes('pocket_mcp_call')) found[k] = m[1];
  }
  if (Object.keys(found).length === 3 && new Set(Object.values(found)).size >= 2) {
    out.variants = found;
    out.hasVariants = true;
  }
  return out;
}

function inspectVersion(label, dir) {
  const readmePath = join(dir, 'README.md');
  const readme = existsSync(readmePath) ? readFileSync(readmePath, 'utf8') : '';
  const us = findUserscript(dir);
  const { src: usSrc, core, error: coreError } = loadUserscriptCore(us?.abs);
  const shPath = join(dir, 'server/install_termux.sh');
  const sh = extractShellDocText(shPath);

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
    surface: `${us?.rel || 'pocket-mcp-g.user.js'} :: ${sysFnSrc?.name || 'buildPrompt'} (rendered)`,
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

  const readmeBytes = utf8Bytes(readme);
  const totalBytes = readmeBytes + sysBytes + remBytes + shBytes;

  return {
    label,
    dir,
    userscriptRel: us?.rel || null,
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
    },
    promptVariants: promptInfo.hasVariants
      ? Object.fromEntries(['A', 'B', 'C'].map((k) => {
          const b = utf8Bytes(promptInfo.variants[k]);
          return [k, { bytes: b, lines: lineCount(promptInfo.variants[k]), est_tokens: estTokens(b), text: promptInfo.variants[k] }];
        }))
      : null,
    items,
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

function runValidateProbes(core) {
  const fn = core?.validateArgs || core?.validateToolArgs || core?.validateCall || null;
  const knownForbid = /unknown\s*tool|未知工具|\[object Object\]/i;
  const probes = [
    {
      id: 'P1_camelCase_oldText',
      label: 'oldText 驼峰误传',
      tool: 'fs_patch',
      args: { path: 'notes/todo.md', oldText: 'a', new_text: 'b' },
      mustMatch: [/\bfs_patch\b/i, /old_text/i],
      forbidRe: knownForbid,
    },
    {
      id: 'P2_string_bool_false',
      label: '"false" 字符串布尔',
      tool: 'fs_patch',
      args: { path: 'notes/todo.md', old_text: 'a', new_text: 'b', replace_all: 'false' },
      mustMatch: [/\bfs_patch\b/i, /replace_all/i, /bool|type|true|false/i],
      forbidRe: knownForbid,
    },
    {
      id: 'P3_end_lt_start',
      label: 'end_line < start_line',
      tool: 'fs_read',
      args: { path: 'notes/todo.md', start_line: 20, end_line: 10 },
      mustMatch: [/\bfs_read\b/i, /end_line/i, /start_line|>=|<|range|line|小于/i],
      forbidRe: knownForbid,
    },
    {
      id: 'P4_deprecated_recursive',
      label: 'recursive:true 废弃键',
      tool: 'fs_delete',
      args: { path: 'notes', recursive: true },
      mustMatch: [/\bfs_delete\b/i, /recursive/i],
      forbidRe: knownForbid,
    },
    {
      id: 'P5_missing_path',
      label: '缺必填 path',
      tool: 'fs_read',
      args: {},
      mustMatch: [/\bfs_read\b/i, /\bpath\b/i],
      forbidRe: knownForbid,
    },
    {
      id: 'P6_unknown_tool',
      label: '未知工具',
      tool: 'fs_rename',
      args: { path: 'a.txt' },
      mustMatch: [/unknown|invalid|unsupported|未知/i, /fs_rename|fs_list|fs_read/i],
      forbidRe: /\[object Object\]/i,
    },
  ];

  if (typeof fn !== 'function') {
    return {
      available: false,
      passed: 0,
      total: probes.length,
      results: probes.map((p) => ({
        id: p.id, label: p.label, tool: p.tool, status: 'SKIP',
        rejected: false, hintMatched: false, message: 'validateArgs not exported',
      })),
    };
  }

  const results = probes.map((p) => {
    const r = invokeValidate(fn, p.tool, p.args);
    const forbidden = p.forbidRe ? p.forbidRe.test(r.message) : false;
    const hintMatched = r.rejected && !forbidden && p.mustMatch.every((re) => re.test(r.message));
    return {
      id: p.id,
      label: p.label,
      tool: p.tool,
      status: hintMatched ? 'PASS' : 'FAIL',
      rejected: r.rejected,
      hintMatched,
      message: r.message,
    };
  });
  const passed = results.filter((r) => r.status === 'PASS').length;
  return { available: true, passed, total: probes.length, results };
}

const escCell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const clip = (s, n = 84) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function printReport(v1, v2, probes) {
  const lines = [];
  lines.push('# PocketMCP-G 文档极简化与消融评测报告');
  lines.push('');
  lines.push(`> **预注册剪枝规则**：\`${PRUNING_RULE}\``);
  lines.push('');
  lines.push('## Step 1 · 非代码/代理可见文本盘点与分类');
  lines.push('');
  lines.push('| 版本 | 表面 (Surface) | Bytes | 行 | 估算 Token | 分类 | 决策 |');
  lines.push('| :--- | :--- | ---: | ---: | ---: | :--- | :--- |');
  for (const it of [...v1.items, ...v2.items]) {
    lines.push(`| ${it.version} | ${escCell(it.surface)} | ${it.bytes} | ${it.lines} | ${it.est_tokens} | \`${it.category}\` | ${it.action} |`);
  }
  lines.push('');
  lines.push('## Step 2 · 体积瘦身对比（v1 vs v2）');
  lines.push('');
  lines.push('| 文本面 | v1 Bytes | v2 Bytes | 差值 | 变化率 | v1 Token | v2 Token |');
  lines.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: |');
  const rows = [
    ['README.md', v1.summary.readme.bytes, v2.summary.readme.bytes],
    ['System Prompt (rendered)', v1.summary.system_prompt.rendered_bytes, v2.summary.system_prompt.rendered_bytes],
    ['Remind Prompt (rendered)', v1.summary.remind_prompt.rendered_bytes, v2.summary.remind_prompt.rendered_bytes],
    ['install_termux.sh (comments+help)', v1.summary.install_termux_docs.bytes, v2.summary.install_termux_docs.bytes],
    ['**合计 Total**', v1.summary.total_text.bytes, v2.summary.total_text.bytes],
  ];
  for (const [name, b1, b2] of rows) {
    const diff = b2 - b1;
    const sign = diff > 0 ? `+${diff}` : `${diff}`;
    lines.push(`| ${name} | ${b1} | ${b2} | ${sign} | ${pctDelta(b1, b2)} | ${estTokens(b1)} | ${estTokens(b2)} |`);
  }
  lines.push('');
  lines.push('## Step 3 · 确定性协议与自纠错探针评测');
  lines.push('');
  if (v2.promptVariants) {
    const aBytes = v2.promptVariants.A.bytes;
    lines.push('### Prompt 三档体积对比（v2 A/B/C）');
    lines.push('');
    lines.push('| 档位 | 定位 | Bytes | 行 | 估算 Token | 相对 A 档节省 | 相对 v1 节省 |');
    lines.push('| :--- | :--- | ---: | ---: | ---: | ---: | ---: |');
    const names = { A: '详尽', B: '精简 (默认)', C: '极简' };
    for (const k of ['A', 'B', 'C']) {
      const pv = v2.promptVariants[k];
      lines.push(`| ${k} | ${names[k]} | ${pv.bytes} | ${pv.lines} | ${pv.est_tokens} | ${pctDelta(aBytes, pv.bytes)} | ${pctDelta(v1.summary.system_prompt.rendered_bytes, pv.bytes)} |`);
    }
    lines.push('');
  } else {
    lines.push('_提示：v2 目标暂未导出区分化的 A/B/C 三档 Prompt 变体（等待 `pocket-mcp-g.user.js` 合并后复跑）。_');
    lines.push('');
  }
  lines.push(`### \`validateArgs\` 自纠错探针（${probes.passed}/${probes.total} PASS${probes.available ? '' : ' · 未导出'}）`);
  lines.push('');
  lines.push('| 探针 | 错误类型 | 工具 | 状态 | 返回自纠错提示 |');
  lines.push('| :--- | :--- | :--- | :---: | :--- |');
  for (const r of probes.results) {
    lines.push(`| \`${r.id}\` | ${r.label} | \`${r.tool}\` | **${r.status}** | ${escCell(clip(r.message))} |`);
  }
  console.log(lines.join('\n'));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.v1 || !args.v2) {
    console.error('Usage: node ablation/inventory_and_eval.mjs --v1 <v1_dir> --v2 <v2_dir> [--out <json_path>] [--strict]');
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
  const probes = runValidateProbes(v2.core);

  const payload = {
    generated_at: new Date().toISOString(),
    pruning_rule: PRUNING_RULE,
    v1: { dir: v1.dir, userscript: v1.userscriptRel, core_loaded: v1.coreLoaded, core_error: v1.coreError, summary: v1.summary, items: v1.items },
    v2: {
      dir: v2.dir, userscript: v2.userscriptRel, core_loaded: v2.coreLoaded, core_error: v2.coreError,
      summary: v2.summary,
      prompt_variants: v2.promptVariants
        ? Object.fromEntries(Object.entries(v2.promptVariants).map(([k, v]) => [k, { bytes: v.bytes, lines: v.lines, est_tokens: v.est_tokens }]))
        : null,
      items: v2.items,
    },
    comparison: {
      readme_delta_bytes: v2.summary.readme.bytes - v1.summary.readme.bytes,
      readme_delta_pct: pctDelta(v1.summary.readme.bytes, v2.summary.readme.bytes),
      system_prompt_delta_bytes: v2.summary.system_prompt.rendered_bytes - v1.summary.system_prompt.rendered_bytes,
      system_prompt_delta_pct: pctDelta(v1.summary.system_prompt.rendered_bytes, v2.summary.system_prompt.rendered_bytes),
      remind_prompt_delta_bytes: v2.summary.remind_prompt.rendered_bytes - v1.summary.remind_prompt.rendered_bytes,
      remind_prompt_delta_pct: pctDelta(v1.summary.remind_prompt.rendered_bytes, v2.summary.remind_prompt.rendered_bytes),
      total_delta_bytes: v2.summary.total_text.bytes - v1.summary.total_text.bytes,
      total_delta_pct: pctDelta(v1.summary.total_text.bytes, v2.summary.total_text.bytes),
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
