import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const { equal: eq, strictEqual: seq, deepEqual: deq, ok, match: mt, doesNotMatch: nmt, throws: thw, doesNotThrow: nthw } = assert;
const SCRIPT_PATH = path.resolve(process.cwd(), 'pocket-mcp-g.user.js');
const SRC = fs.readFileSync(SCRIPT_PATH, 'utf8');
const SRC_BUF = fs.readFileSync(SCRIPT_PATH);
const bLen = (s) => Buffer.byteLength(s, 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jRes = (b, status = 200, headers = '') => ({ status, text: typeof b === 'string' ? b : JSON.stringify(b), headers });
const cTag = (o) => `<pocket_mcp_call>${typeof o === 'string' ? o : JSON.stringify(o)}</pocket_mcp_call>`;
const rTag = (id, tool, status, body) => `<pocket_mcp_result id="${id}" tool="${tool}" status="${status}">\n${body}\n</pocket_mcp_result>`;

function loadExports() {
	const prev = globalThis.__POCKET_MCP_EXPORT__;
	globalThis.__POCKET_MCP_EXPORT__ = true;
	try {
		vm.runInThisContext(SRC, { filename: 'pocket-mcp-g.user.js' });
		return { v2: globalThis.__POCKET_MCP_V2__, v3: globalThis.__POCKET_MCP_V3__, v4: globalThis.__POCKET_MCP_V4__, v5: globalThis.__POCKET_MCP_V5__ };
	} finally {
		if (prev === undefined) delete globalThis.__POCKET_MCP_EXPORT__;
		else globalThis.__POCKET_MCP_EXPORT__ = prev;
	}
}

const { v2: A, v3: apiV3, v4: apiV4, v5: apiV5 } = loadExports();
const LO = 'http://127.0.0.1:', LH = 'http://localhost:', PVS = 'phone_vscreen';

function makeMockDir(name = 'root', initial = {}) {
	const map = new Map();
	const mkErr = (n, m) => Object.assign(new Error(m), { name: n });
	const mkFile = (fname, content = '') => {
		let data = String(content), mtime = Date.now();
		return {
			kind: 'file', name: fname,
			async getFile() { return { name: fname, size: bLen(data), lastModified: mtime, async text() { return data; } }; },
			async createWritable() { let buf = ''; return { async write(c) { buf += String(c); }, async close() { data = buf; mtime = Date.now(); } }; },
		};
	};
	const dir = {
		kind: 'directory', name,
		async getDirectoryHandle(seg, o = {}) {
			const c = map.get(seg);
			if (c) { if (c.kind !== 'directory') throw mkErr('TypeMismatchError', `${seg} is file`); return c; }
			if (!o.create) throw mkErr('NotFoundError', `dir not found: ${seg}`);
			const sub = makeMockDir(seg); map.set(seg, sub); return sub;
		},
		async getFileHandle(seg, o = {}) {
			const c = map.get(seg);
			if (c) { if (c.kind !== 'file') throw mkErr('TypeMismatchError', `${seg} is dir`); return c; }
			if (!o.create) throw mkErr('NotFoundError', `file not found: ${seg}`);
			const fh = mkFile(seg, ''); map.set(seg, fh); return fh;
		},
		async removeEntry(seg) { if (!map.has(seg)) throw mkErr('NotFoundError', `entry not found: ${seg}`); map.delete(seg); },
		async *entries() { for (const kv of map.entries()) yield kv; },
	};
	for (const [k, v] of Object.entries(initial)) map.set(k, typeof v === 'string' ? mkFile(k, v) : makeMockDir(k, v));
	return dir;
}

function createMockDom(opts = {}) {
	const clsOf = (el) => {
		const g = () => new Set(String(el._c || '').split(/\s+/).filter(Boolean));
		const p = (s) => { el._c = [...s].join(' '); };
		return {
			add(...cs) { const s = g(); cs.forEach((c) => c && s.add(c)); p(s); },
			remove(...cs) { const s = g(); cs.forEach((c) => s.delete(c)); p(s); },
			toggle(c, f) { const s = g(), n = f === undefined ? !s.has(c) : !!f; n ? s.add(c) : s.delete(c); p(s); return n; },
			contains(c) { return g().has(c); },
		};
	};
	const rawHtml = (v) => (v && typeof v === 'object' && '__html' in v ? v.__html : String(v ?? ''));
	const idxIds = (str, byId, parent) => {
		for (const m of str.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)) {
			const im = m[2].match(/\bid="([^"]+)"/i);
			if (!im) continue;
			const ch = makeEl(m[1], byId);
			ch.id = im[1];
			const cm = m[2].match(/\bclass="([^"]*)"/i);
			if (cm) ch.className = cm[1];
			ch.parentElement = parent;
			byId.set(ch.id, ch);
		}
	};
	const makeEl = (tag = 'div', byId = new Map()) => {
		const attrs = new Map(), ls = new Map();
		let hv = '', tv = '';
		const el = {
			nodeType: 1, tagName: String(tag).toUpperCase(), _c: '', children: [], childNodes: [],
			parentElement: null, style: {}, dataset: {}, value: '', files: [], disabled: false,
			offsetParent: {}, offsetWidth: 48, offsetHeight: 42, clientWidth: 390, clientHeight: 844,
			scrollHeight: 400, scrollTop: 0, shadowRoot: null,
			get id() { return attrs.get('id') || ''; },
			set id(v) { attrs.set('id', String(v)); if (v) byId.set(String(v), el); },
			get className() { return el._c; },
			set className(v) { el._c = String(v || ''); },
			get textContent() { return el.childNodes.length ? el.childNodes.map((c) => c.nodeValue || c.textContent || '').join('\n') : tv; },
			set textContent(v) { tv = String(v ?? ''); el.childNodes = []; },
			get innerText() { return el.textContent; },
			get innerHTML() { return hv; },
			set innerHTML(v) { hv = rawHtml(v); idxIds(hv, byId, el); },
			appendChild(c) { c.parentElement = el; el.children.push(c); el.childNodes.push(c); if (c.id) byId.set(c.id, c); return c; },
			replaceChildren(...ns) { el.children = []; el.childNodes = []; ns.forEach((n) => el.appendChild(n)); },
			remove() {
				if (!el.parentElement) return;
				for (const a of [el.parentElement.children, el.parentElement.childNodes]) { const i = a.indexOf(el); if (i >= 0) a.splice(i, 1); }
				el.parentElement = null;
			},
			getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
			setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') byId.set(String(v), el); },
			hasAttribute: (k) => attrs.has(k),
			addEventListener(e, fn) { (ls.get(e) || ls.set(e, []).get(e)).push(fn); },
			dispatchEvent(ev) { if (!ev.target) ev.target = el; (ls.get(ev.type) || []).forEach((f) => f(ev)); return true; },
			getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 40 }),
			getRootNode() { let c = el; while (c.parentElement) c = c.parentElement; return c; },
			closest(sel) {
				for (let c = el; c; c = c.parentElement) {
					if (sel === 'button' && c.tagName === 'BUTTON') return c;
					if (sel.includes('#pmcp-root') && c.id === 'pmcp-root') return c;
					if (sel.includes('.send-button') && c.classList.contains('send-button')) return c;
				}
				return null;
			},
			querySelector: (sel) => (sel === '#pmcp-root' ? el.children.find((c) => c.id === 'pmcp-root') || null : sel.includes('message-content') ? el._msg || null : null),
			querySelectorAll: () => [],
			getElementById: (id) => byId.get(id) || null,
			attachShadow() {
				const m = new Map(), sr = makeEl('#shadow-root', m);
				sr.mode = 'open';
				sr.getElementById = (id) => m.get(id) || null;
				sr.appendChild = (c) => {
					c.parentElement = sr; sr.children.push(c);
					const od = Object.getOwnPropertyDescriptor(c, 'innerHTML');
					Object.defineProperty(c, 'innerHTML', {
						configurable: true, get: od.get,
						set(v) { od.set.call(c, v); idxIds(rawHtml(v), m, c); },
					});
					return c;
				};
				return (el.shadowRoot = sr);
			},
			focus() {}, click() {}, matches: () => false,
		};
		el.classList = clsOf(el);
		return el;
	};
	const docIds = new Map(), mount = makeEl('div', docIds), body = makeEl('body', docIds), html = makeEl('html', docIds);
	html.appendChild(body); body.appendChild(mount);
	const ed = makeEl('div', docIds), sendBtn = makeEl('button', docIds), fileInput = makeEl('input', docIds);
	const store = { ...(opts.store || {}) }, loc = { href: opts.url || 'https://gemini.google.com/app' };
	const timers = [], docListeners = new Map();
	let moCb = null, policyCreated = false;
	const refs = { makeEl, docIds, mount, body, html, ed, sendBtn, fileInput, loc, store, timers, docListeners };
	const indexedDB = opts.idbHandles ? {
		open: () => {
			const req = {};
			queueMicrotask(() => {
				req.result = {
					close() {},
					transaction: () => {
						const tx = {
							objectStore: () => ({
								get: (k) => { const r = { result: opts.idbHandles[k] ?? null }; queueMicrotask(() => tx.oncomplete?.()); return r; },
								put: () => { queueMicrotask(() => tx.oncomplete?.()); return {}; },
							}),
						};
						return tx;
					},
				};
				req.onsuccess?.();
			});
			return req;
		},
	} : { open: () => ({}) };
	const glob = {
		console, URL, TextEncoder, TextDecoder, navigator: {},
		innerWidth: opts.innerWidth ?? 390, innerHeight: opts.innerHeight ?? 844, location: loc,
		Event: class { constructor(t, o = {}) { this.type = t; this.bubbles = !!o.bubbles; this.isTrusted = true; } },
		InputEvent: class { constructor(t, o = {}) { this.type = t; this.bubbles = !!o.bubbles; this.inputType = o.inputType; this.data = o.data; } },
		DataTransfer: class { constructor() { const l = []; this.files = l; this.items = { add(f) { l.push(f); } }; } },
		MutationObserver: class { constructor(cb) { moCb = cb; } observe() {} disconnect() {} },
		HTMLTextAreaElement: { prototype: { value: '' } },
		getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', pointerEvents: 'auto' }),
		matchMedia: () => ({ matches: false }),
		setTimeout: opts.captureTimers ? ((fn, ms) => (timers.push({ fn, ms }), timers.length)) : setTimeout,
		clearTimeout: opts.captureTimers ? (() => {}) : clearTimeout,
		setInterval: () => 1, clearInterval: () => {}, indexedDB,
		GM_getValue: (k, d) => (k in store ? store[k] : d),
		GM_setValue: (k, v) => { store[k] = v; },
		document: {
			documentElement: html, body, createElement: (t) => makeEl(t, docIds),
			querySelectorAll: (sel) => {
				if (opts.querySelectorAll) return opts.querySelectorAll(sel, refs);
				if (opts.turns && sel.includes('model-response') && (!opts.bothTurns || sel.includes('user-query'))) return opts.turns;
				if (sel === 'input[type="file"]') return [fileInput];
				if (sel.includes('停止')) return sendBtn.classList.contains('stop') ? [sendBtn] : [];
				if (sel.includes('rich-textarea')) return [ed];
				if (sel.includes('send-button')) return [sendBtn];
				return [];
			},
			addEventListener: (ev, fn) => { (docListeners.get(ev) || docListeners.set(ev, []).get(ev)).push(fn); },
		},
		addEventListener: () => {}, __PMCP_MOUNT__: mount, __PMCP_AUTO_OPEN__: opts.autoOpen ?? true,
	};
	if (opts.trustedTypes) glob.trustedTypes = { createPolicy: (n, r) => (n === 'pocket-mcp-g' && (policyCreated = true), { createHTML: (x) => ({ __html: r.createHTML(x) }) }) };
	if (opts.showDirectoryPicker) glob.showDirectoryPicker = opts.showDirectoryPicker;
	const ctx = vm.createContext(glob);
	ctx.window = ctx; ctx.globalThis = ctx;
	const run = () => (vm.runInContext(SRC, ctx, { filename: 'pocket-mcp-g.user.js' }), mount.children.find((c) => c.id === 'pmcp-root'));
	const clickBtn = (sr, ds) => { const b = makeEl('button', docIds); Object.assign(b.dataset, ds); const ev = new ctx.Event('click'); ev.target = b; sr.dispatchEvent(ev); };
	const $ = (id) => mount.children[0]?.shadowRoot?.getElementById(id) || null;
	return Object.assign(refs, { ctx, run, clickBtn, $, getMoCb: () => moCb, isPolicyCreated: () => policyCreated });
}

test('contract: file size <= 55296 B (54 KiB), MIT v5.5.0 header, protocol 2025-11-25, CSP, monochrome & zero raw control bytes', () => {
	ok(SRC_BUF.length <= 55296, `Expected <= 55296 B (54 KiB), got ${SRC_BUF.length} B`);
	eq(A.PROTOCOL, '2025-11-25');
	eq(A.VERSION, '5.5.0');
	for (const a of [apiV3, apiV4, apiV5]) seq(A, a);
	for (const re of [
		/@name\s+PocketMCP-G\r?\n/, /@version\s+5\.5\.0/, /@license\s+MIT/,
		/@match\s+https:\/\/gemini\.google\.com\/\*/, /@match\s+https:\/\/aistudio\.google\.com\/\*/,
		/@grant\s+GM_xmlhttpRequest/, /@grant\s+GM_getValue/, /@grant\s+GM_setValue/,
		/@connect\s+127\.0\.0\.1/, /@connect\s+localhost/, /@connect\s+raw\.githubusercontent\.com/,
		/@updateURL\s+https:\/\/raw\.githubusercontent\.com\/limuyo\/pocket-mcp-g\/main\/pocket-mcp-g\.user\.js/,
		/@downloadURL\s+https:\/\/raw\.githubusercontent\.com\/limuyo\/pocket-mcp-g\/main\/pocket-mcp-g\.user\.js/, /@run-at\s+document-idle/, /@noframes/,
		/function\s+setHtml\s*\(/, /trustedTypes\?\.createPolicy\('pocket-mcp-g'/,
	]) mt(SRC, re);
	for (const k of ['pmcp_v5', 'pmcp_v4', 'pmcp_v3', 'pmcp_v2']) ok(SRC.includes(`'${k}'`));
	eq((SRC.match(/\.innerHTML\s*=/g) || []).length, 1, 'Expected 1 .innerHTML = inside setHtml');
	for (const re of [/\bGPL\b/i, /\.innerHTML\s*\+=/, /\.outerHTML\s*=/, /insertAdjacentHTML/, /document\.write\s*\(/, /\beval\s*\(/, /new\s+Function\s*\(/, /<\/script>/i, /(linear|radial|conic)-gradient/i, /#(4d6bfe|6b8aff|6366f1)/i]) nmt(SRC, re);
	const badCtrl = [];
	for (let i = 0; i < SRC_BUF.length; i++) { const b = SRC_BUF[i]; if (b < 0x20 && b !== 9 && b !== 10 && b !== 13) badCtrl.push(`${i}:0x${b.toString(16)}`); }
	deq(badCtrl, []);
	for (const tok of [
		'--bg:#ffffff', '--side:#f7f7f8', '--card:#f4f4f5', '--text:#09090b', '--muted:#71717a',
		'--ac:#18181b', '--acf:#ffffff', '--bd:#e4e4e7', '--ub:#f4f4f5',
		'--bg:#09090b', '--side:#111113', '--card:#18181b', '--text:#fafafa', '--muted:#a1a1aa',
		'--ac:#fafafa', '--acf:#09090b', '--bd:#27272a', '--ub:#18181b',
	]) ok(SRC.includes(tok), `Missing token ${tok}`);
});

test('TOOL_DEF: exact 12 snake_case tools and tiers (10 base + 2 Phone Use)', () => {
	const names = Object.keys(A.TOOL_DEF).sort();
	deq(names, ['fs_delete', 'fs_list', 'fs_mkdir', 'fs_patch', 'fs_read', 'fs_search', 'fs_stat', 'fs_write', 'phone_info', PVS, 'phone_vscreen_pair', 'shell_run']);
	for (const n of names) {
		mt(n, /^[a-z]+(_[a-z]+)+$/);
		for (const p of Object.keys(A.TOOL_DEF[n].params)) mt(p, /^[a-z]+(_[a-z]+)*$/);
	}
	for (const [t, tier] of [
		['fs_delete', 'destructive'], ['shell_run', 'destructive'], ['fs_write', 'write'], ['fs_patch', 'write'],
		['fs_mkdir', 'write'], ['fs_read', 'readOnly'], ['phone_info', 'readOnly'], [PVS, 'write'],
		['phone_vscreen_pair', 'destructive'], ['nonexistent', 'destructive'],
	]) eq(A.classifyTool(t), tier);
	deq(A.TOOL_DEF.phone_vscreen.params, { cmd: 'str', session: 'str?', attach_shot: 'bool?' });
	deq(A.TOOL_DEF.phone_vscreen_pair.params, { code: 'str?', token: 'str?', url: 'str?' });
});

test('validateArgs: strict types, rejects "false" bool, bool-as-int, NaN, camelCase params', () => {
	for (const [t, a] of [
		['fs_list', {}], ['fs_search', { query: 'hi', case_sensitive: true }],
		['fs_write', { path: 'a.txt', content: '' }], ['fs_patch', { path: 'a.txt', old_text: 'x', new_text: '' }],
	]) eq(A.validateArgs(t, a).ok, true);
	const b1 = A.validateArgs('fs_search', { query: 'x', case_sensitive: 'false' });
	eq(b1.ok, false); mt(b1.error, /^ERR bad_args\(fs_search\):.*bool.*Expected:/);
	for (const bad of [true, false, NaN, 1.5, '10']) {
		const r = A.validateArgs('fs_read', { path: 'a.txt', start_line: bad });
		eq(r.ok, false); mt(r.error, /^ERR bad_args\(fs_read\):.*int.*Expected:/);
	}
	for (const [t, a, re] of [
		['fs_patch', { path: 'a.txt', oldText: 'a', new_text: 'b' }, /unknown param 'oldText'.*Expected: fs_patch\(/],
		['fs_read', { path: 'a.txt', startLine: 1 }, /unknown param 'startLine'/],
		['fs_delete', { path: 'dir', recursive: true }, /unknown param 'recursive'/],
		['fs_stat', {}, /missing 'path'/],
		['fs_read', { path: 'a.txt', start_line: 10, end_line: 5 }, /end_line < start_line/],
	]) { const r = A.validateArgs(t, a); eq(r.ok, false); mt(r.error, re); }
});

test('buildPrompt & buildRemind: exact A=630 B, B=457 B, C=157 B, remind=112 B and zero self-trigger', () => {
	const [pA, pB, pC, pCt, rem] = [A.buildPrompt('browser', 'A'), A.buildPrompt('browser', 'B'), A.buildPrompt('browser', 'C'), A.buildPrompt('termux', 'C'), A.buildRemind()];
	eq(bLen(pA), 630); eq(bLen(pB), 457); ok(bLen(pB) <= 500); mt(pA, /Bridge ACTIVE/); mt(pA, /fs_list/); mt(pB, /Bridge ACTIVE/); mt(pB, /fs_list/); mt(pB, /xml fence/); mt(pB, /batch/); eq(bLen(pC), 157); ok(bLen(pCt) <= 185); eq(bLen(rem), 112);
	mt(pB, /<pocket_mcp_call>/); mt(pB, /example_1/); mt(pB, /Wait <pocket_mcp_result>\./);
	for (const t of ['fs_list', 'fs_read', 'fs_search', 'fs_stat', 'fs_write', 'fs_patch', 'fs_mkdir', 'fs_delete']) {
		ok(pB.includes(t)); ok(pC.includes(t));
	}
	ok(!pB.includes('shell_run'));
	ok(A.buildPrompt('termux', 'B').includes('shell_run'));
	ok(A.buildPrompt('browser', 'B', 'Reply in Chinese.').endsWith('Reply in Chinese.'));
	for (const txt of [pA, pB, pC, pCt, rem]) deq(A.parseToolCalls(txt), []);
});

test('PERM_MODES & applyPermMode: exactly 2 tiers without mutating input', () => {
	deq(Object.keys(A.PERM_MODES).sort(), ['approval', 'auto']);
	const orig = { mode: 'browser', permMode: 'approval', autoRead: false, autoWrite: false, readOnly: false, custom: 'hi' };
	const autoCfg = A.applyPermMode(orig, 'auto');
	eq(autoCfg.permMode, 'auto'); eq(autoCfg.autoRead, true); eq(autoCfg.autoWrite, true); eq(autoCfg.readOnly, false); eq(autoCfg.custom, 'hi');
	eq(orig.permMode, 'approval'); eq(orig.autoRead, false);
	for (const m of ['approval', 'unknown_mode']) {
		const c = A.applyPermMode(autoCfg, m);
		eq(c.permMode, 'approval'); eq(c.autoRead, false); eq(c.autoWrite, false); eq(c.readOnly, false);
	}
});

test('shouldAutoRun: auto allows all readOnly + write; fs_delete & shell_run NEVER auto-run', () => {
	const ro = ['fs_list', 'fs_read', 'fs_search', 'fs_stat', 'phone_info'];
	const wr = ['fs_write', 'fs_patch', 'fs_mkdir'];
	const ds = ['fs_delete', 'shell_run', 'unknown_tool'];
	const appr = A.applyPermMode({}, 'approval'), auto = A.applyPermMode({}, 'auto');
	for (const t of [...ro, ...wr, ...ds]) eq(A.shouldAutoRun(t, appr), false);
	for (const t of [...ro, ...wr]) eq(A.shouldAutoRun(t, auto), true);
	for (const t of ds) eq(A.shouldAutoRun(t, auto), false);
	const agg = { permMode: 'auto', readOnly: false, autoRead: true, autoWrite: true, autoAll: true, autoDestructive: true, allowDelete: true, allowShell: true };
	for (const t of ds) eq(A.shouldAutoRun(t, agg), false);
	eq(A.shouldAutoRun('fs_read', { permMode: 'approval', autoRead: true, autoWrite: true }), false);
	eq(A.shouldAutoRun('fs_write', { readOnly: true, autoRead: true, autoWrite: true }), false);
	eq(A.shouldAutoRun('fs_read', { readOnly: true, autoRead: true }), true);
});

test('stripProtocolHeader: strips A/B/C headers and preserves normal messages & real calls', () => {
	for (const mode of ['browser', 'termux']) for (const v of ['A', 'B', 'C']) {
		const hdr = A.buildPrompt(mode, v);
		deq(A.stripProtocolHeader(hdr + '\n\nhi'), { hasProto: true, body: 'hi' });
		deq(A.stripProtocolHeader(hdr), { hasProto: true, body: '' });
	}
	deq(A.stripProtocolHeader('hi'), { hasProto: false, body: 'hi' });
	const realCall = cTag({ id: 'c1', tool: 'fs_list', args: {} });
	deq(A.stripProtocolHeader(realCall), { hasProto: false, body: realCall });
	const mid = 'Please note:\n' + A.buildPrompt('browser', 'C');
	deq(A.stripProtocolHeader(mid), { hasProto: false, body: mid });
});

test('groupBubbleSegments: merges consecutive call/result segments into chain groups', () => {
	deq(A.groupBubbleSegments([]), []);
	deq(A.groupBubbleSegments(null), []);
	const sample = [
		'先扫描：', cTag({ id: 'c1', tool: 'fs_list', args: {} }), rTag('c1', 'fs_list', 'ok', 'a.txt'),
		cTag({ id: 'c2', tool: 'fs_read', args: { path: 'a.txt' } }), '再修改：',
		cTag({ id: 'c3', tool: 'fs_patch', args: { path: 'a.txt', old_text: 'x', new_text: 'y' } }), '完成！',
	].join('\n');
	const segs = A.splitBubbleSegments(sample);
	eq(segs.length, 7);
	const g = A.groupBubbleSegments(segs);
	eq(g.length, 5);
	deq(g[0], { type: 'text', content: '先扫描：' });
	eq(g[1].type, 'chain'); eq(g[1].items.length, 3);
	deq(g[1].items.map((x) => x.tool), ['fs_list', 'fs_list', 'fs_read']);
	deq(g[2], { type: 'text', content: '再修改：' });
	eq(g[3].type, 'chain'); eq(g[3].items.length, 1); eq(g[3].items[0].tool, 'fs_patch');
	deq(g[4], { type: 'text', content: '完成！' });
});

test('renderSafeMd: renders markdown, blockquote, italic, protects URLs with **/*/` and neutralizes XSS', () => {
	const md = [
		'# Title', '## Sub', '### Small', '> quoted line 1', '> quoted *italic* line 2',
		'Hello **world** and *em* and *a* *b* with `inline <tag>` and **not `broken`**.',
		'- item 1', '- item 2', '1. first', '2. second',
		'```js', 'const x = "<script>alert(1)</scr" + "ipt>";', '```',
		'[ok](https://example.com/a?b=1&c=2)', '[tricky](https://example.com/a**b*c`d`e/path?x=1&y=2)',
		'`[code-link](https://example.com/nope)`', '[xss](javascript:alert(1))',
		'[data](data:text/html,<svg/onload=alert(1)>)', '[quote](https://example.com/a"onclick="alert(1))',
		'<img src=x onerror=alert(1)>', '<svg onload="alert(2)"></svg>', '> <img src=y onerror=alert(3)>',
	].join('\n');
	const html = A.renderSafeMd(md);
	for (const re of [
		/<h1 class="md-h md-h1">Title<\/h1>/, /<h2 class="md-h md-h2">Sub<\/h2>/, /<h3 class="md-h md-h3">Small<\/h3>/,
		/<blockquote>quoted line 1<br>quoted <em>italic<\/em> line 2<\/blockquote>/,
		/<strong>world<\/strong>/, /<em>em<\/em>/, /<em>a<\/em> <em>b<\/em>/,
		/<code>inline &lt;tag&gt;<\/code>/, /<strong>not <code>broken<\/code><\/strong>/,
		/<ul><li>item 1<\/li><li>item 2<\/li><\/ul>/, /<ol><li>first<\/li><li>second<\/li><\/ol>/,
		/<div class="md-cb">[\s\S]*<span>js<\/span>[\s\S]*<button class="cpb" data-cp="1">复制<\/button>[\s\S]*<pre><code>/,
		/<a href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">ok<\/a>/,
	]) mt(html, re);
	for (const s of [
		'<a href="https://example.com/a**b*c`d`e/path?x=1&amp;y=2" target="_blank" rel="noopener noreferrer">tricky</a>',
		'<code>[code-link](https://example.com/nope)</code>',
		'&lt;img src=x onerror=alert(1)&gt;', '&lt;svg onload=&quot;alert(2)&quot;&gt;',
		'<blockquote>&lt;img src=y onerror=alert(3)&gt;</blockquote>',
	]) ok(html.includes(s));
	for (const re of [/<![bi]\d+!>/, /<img\b/i, /<svg\b/i, /<script\b/i, /href\s*=\s*"javascript:/i, /href\s*=\s*"data:/i, /onclick\s*=\s*"/i]) nmt(html, re);
	eq(A.renderSafeMd(''), '');
});

test('splitBubbleSegments: splits text, call, and result tags in order', () => {
	const sample = [
		'让我先看看目录：', cTag({ id: 'c1', tool: 'fs_list', args: { depth: 1 } }), '再检查一个坏调用：',
		cTag('{broken'), rTag('c1', 'fs_list', 'ok', '[file] a.txt (12 B)'),
		'<pocket_mcp_result status="error" tool="fs_delete" id="c&quot;2">\nDenied by user.\n</pocket_mcp_result>', '整理完成！',
	].join('\n');
	const segs = A.splitBubbleSegments(sample);
	eq(segs.length, 7);
	deq(segs[0], { type: 'text', content: '让我先看看目录：' });
	eq(segs[1].type, 'call'); eq(segs[1].id, 'c1'); eq(segs[1].tool, 'fs_list'); deq(segs[1].args, { depth: 1 });
	deq(segs[2], { type: 'text', content: '再检查一个坏调用：' });
	eq(segs[3].type, 'call'); ok(segs[3].parseError);
	eq(segs[4].type, 'result'); eq(segs[4].id, 'c1'); eq(segs[4].status, 'ok'); eq(segs[4].content, '[file] a.txt (12 B)');
	eq(segs[5].type, 'result'); eq(segs[5].id, 'c"2'); eq(segs[5].tool, 'fs_delete'); eq(segs[5].status, 'error'); eq(segs[5].content, 'Denied by user.');
	deq(segs[6], { type: 'text', content: '整理完成！' });
	deq(A.splitBubbleSegments('plain text'), [{ type: 'text', content: 'plain text' }]);
	deq(A.splitBubbleSegments('   '), []);
});

test('formatInlineAttachments: formats text attachments with readable sizes & safe fences', () => {
	eq(A.formatInlineAttachments([]), '');
	const out = A.formatInlineAttachments([{ name: 'todo.md', size: 12, content: '- buy milk' }, { name: 'doc.md', content: 'has ```code``` inside' }]);
	ok(out.includes('[Attached file: todo.md (12 B)]\n```\n- buy milk\n```'));
	ok(out.includes('[Attached file: doc.md (21 B)]\n````\nhas ```code``` inside\n````'));
});

test('normalizeRelPath: cleans valid paths and rejects traversal/absolute/null', () => {
	eq(A.normalizeRelPath(''), '');
	eq(A.normalizeRelPath('./notes//todo.md'), 'notes/todo.md');
	eq(A.normalizeRelPath('a\\b\\c.txt'), 'a/b/c.txt');
	for (const bad of ['../secret', 'a/../../b', '/etc/passwd', 'C:\\Windows', 'a\0b']) thw(() => A.normalizeRelPath(bad));
});

test('BrowserFS: 8 tools CRUD, depth, start_line/end_line, create_dirs:false, replace_all, non-empty delete', async () => {
	const root = makeMockDir('PhoneDocs', { 'hello.txt': 'line1\nline2\nfoo bar\nfoo baz\nline5', sub: { 'deep.md': 'Hello Deep', nested: { 'x.txt': 'inside' } } });
	const bfs = A.createBrowserFs(() => root);
	const l1 = await bfs.call('fs_list', { depth: 1 });
	eq(l1.status, 'ok'); mt(l1.output, /\[dir\] sub\//); mt(l1.output, /\[file\] hello\.txt/); nmt(l1.output, /deep\.md/);
	mt((await bfs.call('fs_list', { depth: 3 })).output, /sub\/nested\/x\.txt/);
	const rd = await bfs.call('fs_read', { path: 'hello.txt', start_line: 2, end_line: 4 });
	eq(rd.status, 'ok'); mt(rd.output, /2: line2\n3: foo bar\n4: foo baz/);
	const rdBad = await bfs.call('fs_read', { path: 'hello.txt', start_line: 5, end_line: 2 });
	eq(rdBad.status, 'error'); mt(rdBad.output, /end_line < start_line/);
	const s1 = await bfs.call('fs_search', { query: 'hello' });
	eq(s1.status, 'ok'); mt(s1.output, /sub\/deep\.md:1: Hello Deep/);
	eq((await bfs.call('fs_search', { query: 'hello', case_sensitive: true })).output, '(no matches)');
	const st = await bfs.call('fs_stat', { path: 'hello.txt' });
	eq(st.status, 'ok'); eq(JSON.parse(st.output).kind, 'file');
	eq((await bfs.call('fs_write', { path: 'missing/a.txt', content: 'x', create_dirs: false })).status, 'error');
	eq((await bfs.call('fs_write', { path: 'notes/new.txt', content: 'alpha' })).status, 'ok');
	const pAmb = await bfs.call('fs_patch', { path: 'hello.txt', old_text: 'foo', new_text: 'qux' });
	eq(pAmb.status, 'error'); mt(pAmb.output, /matched 2 times/);
	eq((await bfs.call('fs_patch', { path: 'hello.txt', old_text: 'foo', new_text: '$$qux', replace_all: true })).status, 'ok');
	mt((await bfs.call('fs_read', { path: 'hello.txt', start_line: 3, end_line: 4 })).output, /\$\$qux bar\n4: \$\$qux baz/);
	eq((await bfs.call('fs_mkdir', { path: 'empty_dir' })).status, 'ok');
	const dFail = await bfs.call('fs_delete', { path: 'sub' });
	eq(dFail.status, 'error'); mt(dFail.output, /not empty/);
	eq((await bfs.call('fs_delete', { path: 'empty_dir' })).status, 'ok');
	eq((await bfs.call('fs_delete', { path: 'notes/new.txt' })).status, 'ok');
	const tOnly = await bfs.call('shell_run', { command: 'ls' });
	eq(tOnly.status, 'error'); mt(tOnly.output, /termux_only/);
	eq((await A.createBrowserFs(() => root, { readOnly: true }).call('fs_write', { path: 'x.txt', content: '1' })).status, 'error');
});

test('Termux client: strips /mcp, no Auth on /health, custom health timeout, dynamic shell_run timeout', async () => {
	const seen = [];
	const mockReq = async (o) => {
		seen.push(o);
		if (o.url.endsWith('/health')) return jRes({ status: 'ok', root_name: 'shared' });
		const p = JSON.parse(o.body);
		if (p.method === 'initialize') return jRes({ jsonrpc: '2.0', id: p.id, result: { protocolVersion: '2025-11-25' } }, 200, 'Mcp-Session-Id: sess-42');
		if (p.method === 'notifications/initialized') return jRes('', 202);
		return jRes(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: p.id, result: { content: [{ type: 'text', text: 'uid=1000' }] } })}\n`);
	};
	const tmx = A.createTermux(() => ({ termuxUrl: `${LO}3847/mcp/`, token: 'secret-tok' }), mockReq);
	eq(tmx.normalizeBase(`${LO}3847/mcp/`), `${LO}3847`);
	eq(tmx.normalizeBase(`${LH}3847/MCP`), `${LH}3847`);
	const h = await tmx.health(1500);
	eq(h.status, 'ok'); eq(h.root_name, 'shared');
	eq(seen[0].url, `${LO}3847/health`); eq(seen[0].timeout, 1500); eq('Authorization' in seen[0].headers, false);
	eq(tmx.calcTimeout('shell_run', {}), 45000); eq(tmx.calcTimeout('shell_run', { timeout_sec: 10 }), 25000);
	eq(tmx.calcTimeout('shell_run', { timeout_sec: 999 }), 135000); eq(tmx.calcTimeout('fs_list', {}), 30000);
	const res = await tmx.call('shell_run', { command: 'id', timeout_sec: 12 });
	eq(res.status, 'ok'); eq(res.output, 'uid=1000');
	const req = seen.at(-1);
	eq(req.url, `${LO}3847/mcp`); eq(req.timeout, 27000);
	eq(req.headers.Authorization, 'Bearer secret-tok'); eq(req.headers['Mcp-Session-Id'], 'sess-42'); eq(req.headers['MCP-Protocol-Version'], '2025-11-25');
});

test('Termux client regression: stateless server without Mcp-Session-Id initializes only once until reset or 400/404', async () => {
	let inits = 0, failNext = false;
	const tmx = A.createTermux(() => ({ termuxUrl: `${LO}3847` }), async (o) => {
		const p = JSON.parse(o.body);
		if (p.method === 'initialize') { inits++; return jRes({ jsonrpc: '2.0', id: p.id, result: { protocolVersion: '2025-11-25' } }); }
		if (p.method === 'notifications/initialized') return jRes('', 202);
		if (failNext) { failNext = false; return jRes('session expired', 404); }
		return jRes({ jsonrpc: '2.0', id: p.id, result: { content: [{ type: 'text', text: 'ok' }] } });
	});
	eq((await tmx.call('fs_list', {})).status, 'ok');
	eq((await tmx.call('phone_info', {})).status, 'ok');
	eq((await tmx.call('fs_stat', { path: '.' })).status, 'ok');
	eq(inits, 1);
	failNext = true;
	eq((await tmx.call('phone_info', {})).status, 'ok'); eq(inits, 2);
	eq((await tmx.call('phone_info', {})).status, 'ok'); eq(inits, 2);
	tmx.reset();
	eq((await tmx.call('phone_info', {})).status, 'ok'); eq(inits, 3);
});

test('parseToolCalls: ignores example_*, deduplicates, reports bad JSON parseError', () => {
	const seen = new Set();
	const sample = [
		cTag({ id: 'example_1', tool: 'fs_list', args: {} }), cTag({ id: 'EXAMPLE_demo', tool: 'fs_stat', args: { path: 'a' } }),
		cTag({ id: 'c1', tool: 'fs_list', args: { depth: 1 } }), cTag({ id: 'c1', tool: 'fs_list', args: { depth: 2 } }), cTag('{not valid json'),
	].join('\n');
	const first = A.parseToolCalls(sample, seen);
	eq(first.length, 2); eq(first[0].id, 'c1'); deq(first[0].args, { depth: 1 }); ok(first[1].parseError);
	deq(A.parseToolCalls(sample, seen), []);
});

test('formatToolResults: converges status to ok|error and escapes attributes', () => {
	const out = A.formatToolResults([{ id: 'c1', tool: 'fs_list', status: 'ok', output: 'done' }, { id: 'c"2<x>', tool: 'fs_read&>', status: 'denied', output: 'Denied by user.' }]);
	mt(out, /<pocket_mcp_result id="c1" tool="fs_list" status="ok">\ndone\n<\/pocket_mcp_result>/);
	mt(out, /<pocket_mcp_result id="c&quot;2&lt;x&gt;" tool="fs_read&amp;&gt;" status="error">\nDenied by user\.\n<\/pocket_mcp_result>/);
});

test('static & mock-DOM startup: zero self-recursive helpers, mounts boxed shadowRoot, folding, 1-tap perm & upload merge', async () => {
	deq(SRC.match(/(\b[A-Za-z_$][\w$]*)\s*=\s*\([^)]*\)\s*=>\s*\1\(/g) || [], []);
	deq(SRC.match(/(\b[A-Za-z_$][\w$]*)\s*=\s*[A-Za-z_$][\w$]*\s*=>\s*\1\(/g) || [], []);
	deq(SRC.match(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{\s*(?:return\s+)?\1\(/g) || [], []);
	const turns = [];
	const dom = createMockDom({ captureTimers: true, trustedTypes: true, turns, bothTurns: true });
	const { makeEl, docIds, sendBtn, fileInput, timers, store, clickBtn } = dom;
	const uProto = makeEl('user-query', docIds); uProto.textContent = A.buildPrompt('browser', 'B') + '\n\nhi';
	const mc = makeEl('message-content', docIds);
	mc.textContent = ['## Clean Heading', cTag({ id: 'c1', tool: 'fs_list', args: {} }), cTag({ id: 'c2', tool: 'fs_read', args: { path: 'a.md' } }), cTag({ id: 'c3', tool: 'fs_patch', args: { path: 'a.md', old_text: '1', new_text: '2' } })].join('\n');
	const mTurn = makeEl('model-response', docIds); mTurn.textContent = 'G\n' + mc.textContent; mTurn._msg = mc;
	const uRes = makeEl('user-query', docIds); uRes.textContent = [rTag('c1', 'fs_list', 'ok', 'a.md'), rTag('c2', 'fs_read', 'ok', 'hello')].join('\n');
	turns.push(uProto, mTurn, uRes);
	sendBtn.disabled = true;
	let clicks = 0; sendBtn.click = () => { clicks++; };

	let root;
	nthw(() => { root = dom.run(); });
	ok(root); eq(root.classList.contains('boxed'), true); ok(root.shadowRoot); eq(dom.isPolicyCreated(), true);
	const sr = root.shadowRoot;
	eq(dom.$('app').classList.contains('hi'), false);
	const st = sr.children.find((c) => c.tagName === 'STYLE');
	ok(st && st.textContent.includes(':host(.boxed)')); eq(st.textContent.includes('~'), false);

	const cin = dom.$('cin').innerHTML;
	mt(cin, /<span class="ptag">⚡ 协议<\/span><p>hi<\/p>/); nmt(cin, /example_1/);
	mt(cin, /<h2 class="md-h md-h2">Clean Heading<\/h2>/);
	mt(cin, /工具链 · 3 步 \(fs_list, fs_read, fs_patch\)/);
	mt(cin, /<div class="msg r">[\s\S]*回传 2 条工具结果/);

	const sb = dom.$('sb').innerHTML;
	mt(sb, /项目分类/);
	for (const s of ['全部', '工作', '学习', '个人', 'bash server/install_termux.sh --all-storage', '读写全自动 · 删除/命令仍强确认']) ok(sb.includes(s));

	const cp = dom.$('cp');
	mt(cp.innerHTML, /需要审批/);
	clickBtn(sr, { pk: 'p' });
	await new Promise((r) => setImmediate(r));
	mt(cp.innerHTML, /无需审批/);
	eq(JSON.parse(store.pmcp_v5).permMode, 'auto');

	const fi = dom.$('fi');
	await fi.onchange({ target: { files: [{ name: 'a.png', size: 100 }] } }); eq(fileInput.files.length, 1);
	await fi.onchange({ target: { files: [{ name: 'b.pdf', size: 200 }] } }); eq(fileInput.files.length, 2);
	deq(fileInput.files.map((f) => f.name), ['a.png', 'b.pdf']);
	clickBtn(sr, { ra: '1' });
	await new Promise((r) => setImmediate(r));
	eq(fileInput.files.length, 1); eq(fileInput.files[0].name, 'b.pdf');

	timers.length = 0;
	dom.$('ci').value = 'hello retry';
	dom.$('sbtn').onclick();
	const t15 = timers.find((t) => t.ms === 15); ok(t15); timers.length = 0; t15.fn(); eq(clicks, 0);
	const t60 = timers.find((t) => t.ms === 60); ok(t60); sendBtn.disabled = false; t60.fn(); eq(clicks, 1);
});

test('v5 isSafeVScreenUrl: allows only http loopback 18765..18774 and blocks SSRF/userinfo/schemes', () => {
	for (const g of [
		`${LO}18765`, `${LO}18767/`, `${LO}18774/v2/shot/frame_01.jpg`,
		`${LH}18765`, `${LH}18770/v2/ping`, 'http://LOCALHOST:18774/v2/shot/a-b.png',
	]) eq(A.isSafeVScreenUrl(g), true);
	for (const b of [
		'', null, undefined, 18765, {}, `${LO}18764`, `${LO}18775`, `${LO}3847`,
		`${LO}80`, 'http://127.0.0.1', `${LO}018765`, `${LO}18765.5`,
		'https://127.0.0.1:18765', 'https://localhost:18765', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/plain,hi',
		'http://user:pass@127.0.0.1:18765', 'http://user@localhost:18765', 'http://@127.0.0.1:18765', `${LO}18765@evil.com`,
		'http://127.0.0.2:18765', 'http://0.0.0.0:18765', 'http://[::1]:18765', 'http://192.168.1.1:18765',
		'http://evil.com:18765', 'http://localhost.evil.com:18765', `${LO}18765\\@evil.com`,
		`${LO}18765/v2/shot/a b.jpg`, `${LO}18765/v2/shot/a\nb.jpg`,
	]) eq(A.isSafeVScreenUrl(b), false);
});

test('v5 classifyVScreenCmd: classifies readOnly, write, and destructive commands accurately', () => {
	for (const c of [
		'status', 'vscreen status', '  VSCREEN   diag --verbose ', 'apps', 'permissions', 'events', 'tasks', 'guide',
		'remembered', 'help', 'look', 'look --full', 'zoom 10 20 30 40', 'frames', 'act', 'act --help', 'act --json --dry-run',
		'sound', 'sound list', 'sound list --json', 'keep', 'keep list', 'schedule', 'schedule list', 'note', 'note list',
		'note show todo-1', 'task', 'task 42', 'task status 42',
	]) eq(A.classifyVScreenCmd(c), 'readOnly');
	for (const c of [
		'', null, undefined, 'launch 设置', 'vscreen launch com.android.settings', 'act "tap 100 200"', 'act tap 1 2',
		'collect', 'spots', 'ask "ok?"', 'teach step1', 'title demo', 'done', 'release', 'handoff out', 'handoff park',
		'handoff unpark', 'stop', 'note hello', 'note save memo', 'sound mute', 'keep off', 'schedule 09:00', 'task cancel 42',
	]) eq(A.classifyVScreenCmd(c), 'write');
	for (const c of [
		'stop --force', 'stop -f', 'vscreen STOP --force', 'stop --quiet -f', 'handoff in', 'handoff IN',
		'vscreen handoff In', 'fix', 'fix perms', 'elevate', 'elevate system', 'reset', 'revoke', 'revoke all',
	]) eq(A.classifyVScreenCmd(c), 'destructive');
});

test('v5 shouldAutoRun: auto allows safe phone_vscreen, ALWAYS blocks destructive & phone_vscreen_pair', () => {
	const auto = A.applyPermMode({}, 'auto'), appr = A.applyPermMode({}, 'approval');
	for (const a of [{ cmd: 'status' }, { cmd: 'look' }, { cmd: 'launch 设置' }, undefined]) eq(A.shouldAutoRun(PVS, auto, a), true);
	eq(A.shouldAutoRun(PVS, appr, { cmd: 'status' }), false);
	eq(A.shouldAutoRun(PVS, appr, { cmd: 'launch 设置' }), false);
	eq(A.shouldAutoRun('phone_vscreen_pair', appr, { code: 'avc_123' }), false);
	const agg = { permMode: 'auto', autoRead: true, autoWrite: true, readOnly: false, autoAll: true, autoDestructive: true };
	eq(A.shouldAutoRun('fs_delete', agg), false);
	eq(A.shouldAutoRun('shell_run', agg), false);
	eq(A.shouldAutoRun('phone_vscreen_pair', agg, { code: 'avc_123' }), false);
	for (const cmd of ['stop --force', 'stop -f', 'handoff in', 'handoff IN', 'fix', 'elevate system', 'reset', 'revoke']) eq(A.shouldAutoRun(PVS, agg, { cmd }), false);
	eq(A.shouldAutoRun(PVS, { autoRead: true, autoWrite: false }, { cmd: 'status' }), true);
	eq(A.shouldAutoRun(PVS, { autoRead: true, autoWrite: false }, { cmd: 'launch 设置' }), false);
	eq(A.shouldAutoRun(PVS, { autoRead: true, autoWrite: false }), false);
	eq(A.shouldAutoRun(PVS, { autoRead: false, autoWrite: true }), true);
	eq(A.shouldAutoRun(PVS, { readOnly: true, autoRead: true, autoWrite: true }, { cmd: 'status' }), true);
	eq(A.shouldAutoRun(PVS, { readOnly: true, autoRead: true, autoWrite: true }, { cmd: 'launch 设置' }), false);
});

test('v5 buildPrompt & stripProtocolHeader: zero-overhead browser + compact +vscreen variants', () => {
	eq(bLen(A.buildPrompt('browser', 'A')), 630); eq(bLen(A.buildPrompt('browser', 'B')), 457);
	eq(bLen(A.buildPrompt('browser', 'C')), 157); eq(bLen(A.buildRemind()), 112);
	eq(A.buildPrompt('browser', 'B').includes(PVS), false);
	const [bvA, bvB, bvC, tvB, tvC] = [
		A.buildPrompt('browser+vscreen', 'A'), A.buildPrompt('browser+vscreen', 'B'), A.buildPrompt('browser+vscreen', 'C'),
		A.buildPrompt('termux+vscreen', 'B'), A.buildPrompt('termux+vscreen', 'C'),
	];
	eq(bLen(bvB), 603); ok(bLen(bvB) <= 620); mt(bvB, /Bridge ACTIVE/); mt(bvB, /xml fence/); mt(bvB, /batch/); mt(bvB, /phone_vscreen\(cmd="status"\)/); mt(bvA, /Bridge ACTIVE/); ok(bLen(bvC) <= 215);
	mt(bvA, /VScreen cmds:/); mt(bvA, /<screen-data>/);
	ok(bvB.includes('phone_vscreen(cmd,session?,attach_shot?)'));
	ok(bvB.includes('phone_vscreen_pair(code?,token?,url?)'));
	ok(bvC.includes('phone_vscreen,phone_vscreen_pair Wait.'));
	ok(tvB.includes('shell_run') && tvB.includes(PVS));
	ok(tvC.includes('shell_run') && tvC.includes('phone_vscreen_pair'));
	for (const mode of ['browser', 'termux', 'browser+vscreen', 'termux+vscreen']) for (const v of ['A', 'B', 'C']) {
		const hdr = A.buildPrompt(mode, v);
		deq(A.parseToolCalls(hdr), []);
		deq(A.stripProtocolHeader(hdr + '\n\nhello'), { hasProto: true, body: 'hello' });
		deq(A.stripProtocolHeader(hdr), { hasProto: true, body: '' });
	}
});

test('v5 createVScreen.scan: 18765 fail auto-scans to 18767, anonymous:true, matches token port', async () => {
	const seen = [], cfg = { vsToken: 'avs_u7_secret999' };
	let saved = 0;
	const vs = A.createVScreen(() => cfg, async (req) => {
		seen.push(req); eq(req.anonymous, true); eq(req.timeout, 500); mt(req.url, /\?me=u7&n=[a-z0-9]+$/);
		if (req.url.startsWith(`${LO}18765/`)) throw new Error('Net');
		if (req.url.startsWith(`${LO}18766/`)) return jRes({ ok: true, matched: false });
		if (req.url.startsWith(`${LO}18767/`)) return jRes({ ok: true, matched: true });
		throw new Error('Timeout');
	}, null, () => { saved++; });
	const r = await vs.scan();
	eq(r.ok, true); eq(r.via, 'direct'); eq(r.url, `${LO}18767`); eq(r.paired, true);
	eq(cfg.vsUrl, `${LO}18767`); eq(saved, 1); eq(seen.length, 3);
});

test('v5 createVScreen.pair: avc_ POST body (no query string) & NEVER echoes plaintext code/token', async () => {
	const reqs = [], cfg = { vsUrl: `${LO}18767` };
	const secretCode = 'avc_onetime_secret_XYZ', secretTok = 'avs_42_super_secret_TOKEN';
	let saved = 0;
	const vs = A.createVScreen(() => cfg, async (req) => {
		reqs.push(req);
		if (req.url.endsWith('/v2/pair/exchange')) return jRes({ ok: true, token: secretTok });
		if (req.url.includes('/v2/ping')) return jRes({ ok: true, matched: true });
		return jRes('', 404);
	}, null, () => { saved++; });
	eq((await vs.pair({ code: secretCode, url: 'http://evil.com:18765' })).status, 'error');
	const res = await vs.pair({ code: secretCode });
	eq(res.status, 'ok'); eq(cfg.vsToken, secretTok); eq(saved, 1);
	eq(res.output.includes(secretCode), false); eq(res.output.includes(secretTok), false);
	const pr = reqs.find((r) => r.method === 'POST');
	eq(pr.url, `${LO}18767/v2/pair/exchange`); eq(pr.url.includes('?'), false); eq(pr.anonymous, true);
	deq(JSON.parse(pr.body), { code: secretCode });
	const rt = await vs.pair({ token: 'avs_99_manual_SECRET' });
	eq(rt.status, 'ok'); eq(cfg.vsToken, 'avs_99_manual_SECRET'); eq(rt.output.includes('avs_99_manual_SECRET'), false);
});

test('v5 createVScreen: 403 BROWSER_REFUSED auto-switches to Termux relay (or honest error if offline)', async () => {
	const relays = [], shotBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;
	const gm403 = async (req) => {
		if (req.url.includes('/v2/')) return jRes({ ok: false, code: 'BROWSER_REFUSED' }, 403);
		if (req.url === `${LO}3847/vscreen/shot/s1.jpg`) {
			eq(req.headers.Authorization, 'Bearer mcp-secret'); eq(req.responseType, 'arraybuffer');
			return { status: 200, text: '', response: shotBytes, headers: '' };
		}
		return jRes('', 404);
	};
	const relay = async (tool, args) => (relays.push({ tool, args }), { status: 'ok', output: '<screen-data>Settings</screen-data>\n[vscreen_shots: s1.jpg, ../evil.jpg]', headers: '' });
	const vs1 = A.createVScreen(() => ({ vsUrl: `${LO}18765`, vsToken: 'avs_1_tok', termuxUrl: `${LO}3847`, token: 'mcp-secret' }), gm403, relay);
	const r1 = await vs1.run({ cmd: 'look' });
	eq(r1.status, 'ok'); eq(r1.via, 'relay'); eq(vs1.state().via, 'relay');
	eq(relays.length, 1); eq(relays[0].tool, PVS); eq(relays[0].args.cmd, 'look');
	eq(r1.files.length, 1); eq(r1.files[0].name, 's1.jpg'); eq(r1.files[0].size, 4);
	const vs2 = A.createVScreen(() => ({ vsUrl: `${LO}18765`, vsToken: 'avs_1_tok' }), gm403, relay);
	const r2 = await vs2.run({ cmd: 'look' });
	eq(r2.status, 'error');
	eq(r2.output, 'ERR 403 BROWSER_REFUSED: Agent-VScreen rejected Origin header; start Termux relay (pocket_mcp_server.py)');
});

test('v5 createVScreen.run: headers, SSRF shot filtering (max 4), ArrayBuffer fetch & confirm hint', async () => {
	const fetched = [], pngBuf = new Uint8Array([137, 80, 78, 71, 1, 2]).buffer;
	let mode = 'ok';
	const vs = A.createVScreen(() => ({ vsUrl: `${LO}18767`, vsToken: 'avs_7_toksecret' }), async (req) => {
		fetched.push(req);
		if (req.url.endsWith('/v2/run')) {
			eq(req.headers['X-VScreen-Lang'], 'zh'); eq(req.headers.Authorization, 'Bearer avs_7_toksecret');
			eq(req.anonymous, true); eq(req.timeout, 75000);
			const b = JSON.parse(req.body); eq(b.session, 'pocketmcp'); eq(b.request_id, 'req-9');
			if (mode === 'confirm') return jRes({ ok: false, text: 'waiting', code: 'CONFIRM_PENDING', next: 'retry' });
			return jRes({
				ok: true, text: '<screen-data>Home</screen-data>',
				images: [
					'http://evil.com/v2/shot/bad1.jpg', `${LO}80/v2/shot/bad2.jpg`, 'file:///etc/passwd',
					`${LO}18767/v2/other/bad3.jpg`, `${LO}18767/v2/shot/../bad4.jpg`,
					`${LO}18767/v2/shot/s1.png`, '/v2/shot/s2.jpg', 's3.webp',
					`${LH}18767/v2/shot/s4.png`, `${LO}18767/v2/shot/s5_over_cap.png`,
				],
			});
		}
		eq(req.responseType, 'arraybuffer');
		return { status: 200, text: '', response: pngBuf, headers: '' };
	});
	const r = await vs.run({ cmd: 'look', reqId: 'req-9' });
	eq(r.status, 'ok'); eq(r.output, '<screen-data>Home</screen-data>');
	deq(r.files.map((f) => f.name), ['s1.png', 's2.jpg', 's3.webp', 's4.png']);
	eq(r.files[0].type, 'image/png'); eq(r.files[1].type, 'image/jpeg'); eq(r.files[2].type, 'image/webp');
	eq((await r.files[0].arrayBuffer()).byteLength, 6);
	eq(fetched.some((x) => /evil\.com|:80\/|file:|other|\.\./.test(x.url)), false);
	eq(await vs.fetchShot('http://evil.com/v2/shot/x.jpg'), null);
	mode = 'confirm';
	const rc = await vs.run({ cmd: 'elevate system', reqId: 'req-9', attach_shot: false });
	eq(rc.status, 'error'); mt(rc.output, /[code=CONFIRM_PENDING next=retry]/); mt(rc.output, /请在手机 Agent-VScreen 强确认页点击允许后重试/);
});

test('v5 mock-DOM: sidebar vscreen card, bottom toggle capsule -> +vscreen prompt, welcome pills & v4 migration', async () => {
	const dom = createMockDom({
		captureTimers: true,
		store: { pmcp_v4: JSON.stringify({ mode: 'browser', variant: 'B', cats: ['工作', '学习', '个人', '自定义'], custom: 'from_v4' }) },
		});
	const sr = dom.run().shadowRoot;
	const sb = dom.$('sb').innerHTML, cin = dom.$('cin').innerHTML;
	for (const l of ['📱 副屏', '直连', '启用', '配对', '扫端口', '👁 看屏', '✓ 结束', '自定义']) ok(sb.includes(l));
	for (const p of ['📋 整理', '🔍 搜索', '📱 开设置', '👁 看副屏']) ok(cin.includes(p));
	dom.clickBtn(sr, { a: 'vst' });
	eq(JSON.parse(dom.store.pmcp_v5).vsOn, true); eq(JSON.parse(dom.store.pmcp_v5).custom, 'from_v4');
	dom.$('ci').value = '帮我看屏幕';
	dom.$('sbtn').onclick();
	ok(dom.ed.textContent.includes('phone_vscreen(cmd,session?,attach_shot?)'));
	ok(dom.ed.textContent.includes('帮我看屏幕'));
});

test('v5.1 isInitialConvPromotion: distinguishes /app -> /app/<id> from real conversation switches', () => {
	const G = 'https://gemini.google.com', AS = 'https://aistudio.google.com';
	for (const [u1, u2] of [
		[`${G}/app`, `${G}/app/7a8b9c0d1e2f`], [`${G}/app/`, `${G}/app/abcdef1234`],
		[`${G}/u/0/app`, `${G}/u/0/app/xyz9876`], [`${G}/gem/coding`, `${G}/gem/coding/c12345`],
		[`${AS}/prompts/new_chat`, `${AS}/prompts/1AbCdEf9`], [`${AS}/app/apps`, `${AS}/apps/drive1234`],
	]) eq(A.isInitialConvPromotion(u1, u2), true);
	for (const [u1, u2] of [
		[`${G}/app/aaa1111`, `${G}/app/bbb2222`], [`${G}/app/aaa1111`, `${G}/app`], [`${G}/app`, `${G}/app`],
		[`${G}/app`, `${AS}/app/123456`], [`${AS}/prompts/new_chat`, `${AS}/prompts/new_chat`],
	]) eq(A.isInitialConvPromotion(u1, u2), false);
});

test('v5.1 detectShorthandCalls: flags bare JSON calls for known tools without auto-executing, ignores tags/unknown/example', () => {
	const r1 = A.detectShorthandCalls('好的，我来列目录：\n```json\n{"id":"list_largest","tool":"fs_list","args":{"path":".","depth":2}}\n```');
	eq(r1.length, 1); eq(r1[0].tool, 'fs_list'); eq(r1[0].id, 'list_largest'); deq(r1[0].args, { path: '.', depth: 2 });
	eq(A.detectShorthandCalls('{"tool":"fs_read","args":{"path":"a.md"}}').length, 1);
	deq(A.detectShorthandCalls(cTag({ id: 'c1', tool: 'fs_list', args: {} })), []);
	deq(A.detectShorthandCalls('{"tool":"not_a_tool","args":{}}'), []);
	deq(A.detectShorthandCalls('{"id":"example_1","tool":"fs_list","args":{}}'), []);
});

test('v5.1 fenced/escaped/padded <pocket_mcp_call> & screen-reader prefix in stripProtocolHeader', () => {
	const segs = A.splitBubbleSegments(['先查两步：', '```xml', '<pocket_mcp_call >{"id":"c1","tool":"fs_list","args":{}}</pocket_mcp_call>', cTag({ id: 'c2', tool: 'fs_stat', args: { path: 'a.txt' } }), '```'].join('\n'));
	eq(segs.length, 3); deq(segs[0], { type: 'text', content: '先查两步：' }); eq(segs[1].id, 'c1'); eq(segs[2].id, 'c2');
	const pe = A.parseToolCalls('&lt;pocket_mcp_call&gt;{&quot;id&quot;:&quot;e1&quot;,&quot;tool&quot;:&quot;fs_list&quot;,&quot;args&quot;:{}}&lt;/pocket_mcp_call&gt;');
	eq(pe.length, 1); eq(pe[0].id, 'e1'); eq(pe[0].tool, 'fs_list');
	const hdr = A.buildPrompt('browser', 'B');
	deq(A.stripProtocolHeader('你说 ' + hdr + '\n\n找最大的文件'), { hasProto: true, body: '找最大的文件' });
	deq(A.stripProtocolHeader('You said ' + hdr + '\n\nhello'), { hasProto: true, body: 'hello' });
});

test('v5.1 cleanEditorText & isStopButton: strips Quill zero-width ghosts and never mistakes Stop for Send', () => {
	eq(A.cleanEditorText('\u200b\ufeff\u00a0  \n'), '');
	eq(A.cleanEditorText('\u200bhello\u00a0world'), 'hello world');
	const mk = (cls, aria, stopIco = false, tag = 'BUTTON', fi = '') => ({
		tagName: tag, className: cls,
		getAttribute: (k) => (k === 'aria-label' ? aria : k === 'fonticon' ? fi : null),
		closest: () => null, querySelector: (s) => (stopIco && s.includes('stop') ? {} : null),
	});
	eq(A.isStopButton(mk('send-button stop', '停止回答')), true);
	eq(A.isStopButton(mk('send-button', 'Stop response')), true);
	eq(A.isStopButton(mk('send-button', '', true)), true);
	eq(A.isStopButton(mk('', '', false, 'MAT-ICON', 'stop')), true);
	eq(A.isStopButton(mk('send-button submit', '发送消息', false)), false);
	eq(A.isStopButton(mk('send-button', 'Send message', false)), false);
});

test('v5.1 extractTurnText: skips visually-hidden labels, buttons & model-thoughts; preserves newlines & code blocks', () => {
	const txt = (v) => ({ nodeType: 3, nodeValue: v });
	const nd = (tag, { cls = '', ah = null, ch = [], text = '' } = {}) => ({
		nodeType: 1, tagName: tag, className: cls, childNodes: ch,
		textContent: text || ch.map((c) => c.nodeValue || c.textContent || '').join(''),
		getAttribute: (k) => (k === 'aria-hidden' ? ah : null),
		querySelector: (s) => (s === 'code' ? ch.find((c) => c.tagName === 'CODE') || null : null),
	});
	const out = A.extractTurnText(nd('MODEL-RESPONSE', {
		ch: [
			nd('MODEL-THOUGHTS', { ch: [txt(cTag({ id: 'draft', tool: 'fs_delete', args: { path: 'x' } }))] }),
			nd('SPAN', { cls: 'cdk-visually-hidden', ch: [txt('你说')] }),
			nd('P', { ch: [txt('第一段')] }),
			nd('UL', { ch: [nd('LI', { ch: [txt('条目一')] }), nd('LI', { ch: [txt('条目二')] })] }),
			nd('DIV', { cls: 'code-block-decoration', ch: [txt('xml 复制代码')] }),
			nd('PRE', { ch: [nd('CODE', { cls: 'language-xml', text: cTag({ id: 'real1', tool: 'fs_list', args: {} }) })] }),
			nd('BUTTON', { ch: [txt('复制')] }),
		],
	}));
	ok(!out.includes('draft')); ok(!out.includes('你说')); ok(!out.includes('复制代码'));
	ok(out.includes('第一段\n')); ok(out.includes('- 条目一'));
	ok(out.includes('```xml\n' + cTag({ id: 'real1', tool: 'fs_list', args: {} }) + '\n```'));
});

test('v5.1 BrowserFS resilience: unreadable file or folder never aborts fs_list / fs_search', async () => {
	const root = {
		kind: 'directory', name: '下载',
		async *entries() {
			yield ['temp.crdownload', { kind: 'file', name: 'temp.crdownload', async getFile() { throw new Error('NotReadableError'); } }];
			yield ['movie.mp4', { kind: 'file', name: 'movie.mp4', async getFile() { return { name: 'movie.mp4', size: 1048576, text: async () => 'hello needle' }; } }];
			yield ['locked', { kind: 'directory', name: 'locked', async *entries() { throw new Error('NotAllowedError'); } }];
		},
	};
	const bfs = A.createBrowserFs(() => root);
	const ls = await bfs.call('fs_list', { path: '.', depth: 2 });
	eq(ls.status, 'ok'); mt(ls.output, /\[file\] movie\.mp4 \(1\.00 MB\)/); mt(ls.output, /\[file\] temp\.crdownload \(\?\)/);
	const sr = await bfs.call('fs_search', { query: 'needle' });
	eq(sr.status, 'ok'); mt(sr.output, /movie\.mp4:1: hello needle/);
});

test('v5.1 e2e mock-DOM: /app -> /app/<id> URL promotion, autoSend default, thoughts skip, Stop guard & cross-turn call_id reuse', async () => {
	const dlDir = makeMockDir('下载', { 'movie.mp4': 'x'.repeat(2048), 'note.txt': 'hi' });
	dlDir.queryPermission = dlDir.requestPermission = async () => 'granted';
	const turns = [], sent = [];
	let stopClicks = 0;
	const dom = createMockDom({
		idbHandles: { p_dl: dlDir }, showDirectoryPicker: async () => dlDir,
		store: { pmcp_v5: JSON.stringify({ mode: 'browser', permMode: 'auto', variant: 'B', projects: [{ id: 'dl', name: '下载', cat: '个人', mode: 'browser' }], activePid: 'dl' }) },
		turns,
	});
	const { makeEl, docIds, ed, sendBtn, loc } = dom;
	ed.className = 'ql-editor ql-blank';
	sendBtn.className = 'send-button submit'; sendBtn.setAttribute('aria-label', '发送消息');
	sendBtn.click = () => { if (sendBtn.classList.contains('stop')) { stopClicks++; return; } sent.push(ed.textContent); ed.textContent = '\u200b'; };
	const sr = dom.run().shadowRoot, moCb = dom.getMoCb();
	await sleep(40);

	dom.$('ci').value = '找最大的文件';
	dom.$('sbtn').onclick();
	await sleep(90);
	eq(sent.length, 1); ok(sent[0].includes('```xml\n<pocket_mcp_call>')); eq(ed.classList.contains('ql-blank'), false);

	sendBtn.className = 'send-button stop'; sendBtn.setAttribute('aria-label', '停止回答');
	loc.href = 'https://gemini.google.com/app/conv987654321';
	const pushM = (msg, pre = '') => { const m = makeEl('model-response', docIds), mc = makeEl('message-content', docIds); mc.textContent = msg; m._msg = mc; m.textContent = pre + msg; turns.push(m); };
	pushM('```xml\n' + cTag({ id: 'list_largest', tool: 'fs_list', args: { path: '.' } }) + '\n```', cTag({ id: 'thought_draft', tool: 'fs_delete', args: { path: 'movie.mp4' } }) + '\n');
	moCb(); await sleep(260);
	eq(stopClicks, 0); eq(sent.length, 1);

	sendBtn.className = 'send-button submit'; sendBtn.setAttribute('aria-label', '发送消息');
	moCb(); await sleep(420);
	eq(sent.length, 2); mt(sent[1], /<pocket_mcp_result id="list_largest" tool="fs_list" status="ok">/); mt(sent[1], /movie\.mp4 \(2\.0 KB\)/); ok(!sent[1].includes('thought_draft'));

	pushM(cTag({ id: 'list_largest', tool: 'fs_stat', args: { path: 'movie.mp4' } }));
	moCb(); await sleep(420);
	eq(sent.length, 3); mt(sent[2], /tool="fs_stat" status="ok"/); mt(sent[2], /"size":2048/);

	dom.$('ci').value = '顺便总结一下';
	pushM(cTag({ id: 'c3', tool: 'fs_read', args: { path: 'note.txt' } }));
	moCb(); await sleep(380);
	eq(sent.length, 3); mt(dom.$('prb').innerHTML, /待回传 1 条/);

	dom.$('sbtn').onclick(); await sleep(120);
	eq(sent.length, 4); mt(sent[3], /<pocket_mcp_result id="c3" tool="fs_read" status="ok">/); mt(sent[3], /顺便总结一下/); eq(dom.$('prb').classList.contains('hi'), true);

	loc.href = 'https://gemini.google.com/app/other999999'; turns.length = 0;
	pushM(cTag({ id: 'old_hist', tool: 'fs_list', args: {} }));
	moCb(); await sleep(380);
	eq(sent.length, 4);
});

test('v5.1 shorthand 1-shot auto-remind: fires once, never loops on synthetic click', async () => {
	const turns = [], sent = [];
	const dom = createMockDom({
		url: 'https://gemini.google.com/app/test123',
		turns,
	});
	dom.sendBtn.className = 'send-button';
	dom.sendBtn.click = () => { sent.push(dom.ed.textContent); dom.ed.textContent = ''; (dom.docListeners.get('click') || []).forEach((fn) => fn({ target: dom.sendBtn, isTrusted: true })); };
	const sr = dom.run().shadowRoot, moCb = dom.getMoCb();
	dom.$('ci').value = '列目录'; dom.$('sbtn').onclick();
	await sleep(90); eq(sent.length, 1);

	for (const expected of [2, 2]) {
		const sh = dom.makeEl('model-response', dom.docIds);
		sh.textContent = '```json\n{"tool":"fs_list","args":{"path":"."}}\n```';
		turns.push(sh); moCb(); await sleep(340); eq(sent.length, expected);
	}
	eq(sent[1], A.buildRemind());
	mt(dom.$('cin').innerHTML, /未包裹协议标签/);
});

test('v5.2 DeepSeek-style UI: borderless monochrome header, open edge-to-edge turns, no G avatar & floating rounded composer', () => {
	const turns = [];
	const dom = createMockDom({ captureTimers: true, turns, bothTurns: true });
	const u = dom.makeEl('user-query', dom.docIds); u.textContent = 'hello';
	const m = dom.makeEl('model-response', dom.docIds); m.textContent = 'Calm monochrome reply.';
	turns.push(u, m);
	const sr = dom.run().shadowRoot;
	const css = sr.children.find((c) => c.tagName === 'STYLE').textContent;
	const shell = sr.children.find((c) => c.tagName !== 'STYLE').innerHTML;
	const top = dom.$('top').innerHTML, cin = dom.$('cin').innerHTML;
	const cp = dom.$('cp').innerHTML, sb = dom.$('sb').innerHTML;
	for (const r of ['height:48px', 'border-radius:24px', 'border-radius:20px', 'border-radius:14px', 'border-radius:999px', 'line-height:1.7']) ok(css.includes(r), r);
	nmt(css, /(linear|radial|conic)-gradient/i);
	for (const a of ['data-a="sb"', 'id="mb"', 'data-a="mdl"', 'data-a="nw"', 'data-a="th"', 'data-a="ex"']) ok(top.includes(a), a);
	nmt(top, /<svg\b/i); nmt(shell, /<svg\b/i);
	nmt(cin, /class="av\b|>\s*G\s*<\/(div|span|i|b)>/);
	for (const re of [/data-a="cpm" data-v="0"/, /data-a="cpm" data-v="1"/, /data-a="rmd"/, /data-a="redo" data-v="1"/]) mt(cin, re);
	for (const s of ['placeholder="给 Gemini 发送消息"', '内容由 AI 生成 · PocketMCP v5.5.0', 'id="upb"', 'id="sbtn"']) ok(shell.includes(s), s);
	mt(cp, /data-pk="p"/); mt(cp, /data-a="vst"[\s\S]*副屏/); mt(cp, /data-a="pd"/); mt(sb, /data-ck="mcpAuto"/);
});

test('v5.2 per-turn render cache: unchanged turn hits cache while streaming last turn & clearRenderCache resets stats', () => {
	const turns = [];
	const dom = createMockDom({ captureTimers: true, turns, bothTurns: true });
	const u = dom.makeEl('user-query', dom.docIds); u.textContent = 'first prompt';
	const m = dom.makeEl('model-response', dom.docIds); m.textContent = 'streaming chunk 1';
	turns.push(u, m);
	const sr = dom.run().shadowRoot, v5 = dom.ctx.__POCKET_MCP_V5__;
	const snap = () => { const s = v5.getPerfStats(); return { hits: s.hits, misses: s.misses, size: s.size }; };
	deq(snap(), { hits: 0, misses: 2, size: 2 });
	const flush = () => { dom.timers.length = 0; dom.getMoCb()([{ target: m }]); const t = dom.timers.find((x) => x.ms === 24); ok(t); t.fn(); };
	m.textContent = 'streaming chunk 1 + chunk 2'; flush();
	eq(snap().hits, 1); eq(snap().misses, 3); mt(dom.$('cin').innerHTML, /chunk 2/);
	m.textContent = 'streaming chunk 1 + chunk 2 + chunk 3'; flush();
	eq(snap().hits, 2); eq(snap().misses, 4);
	v5.clearRenderCache();
	deq(snap(), { hits: 0, misses: 0, size: 0 });
});

test('v5.2 lazy sidebar: closed sidebar skips #sb innerHTML rewrite during background tool exec and flushes on open', async () => {
	const dlDir = makeMockDir('ws', { 'a.txt': 'ok' });
	dlDir.queryPermission = dlDir.requestPermission = async () => 'granted';
	const turns = [], sent = [];
	const dom = createMockDom({
		innerWidth: 390, idbHandles: { p_ws: dlDir },
		store: { pmcp_v5: JSON.stringify({ mode: 'browser', permMode: 'auto', variant: 'B', projects: [{ id: 'ws', name: 'ws', cat: '工作', mode: 'browser' }], activePid: 'ws' }) },
		turns,
	});
	dom.sendBtn.className = 'send-button submit';
	dom.sendBtn.click = () => { sent.push(dom.ed.textContent); dom.ed.textContent = ''; };
	const sr = dom.run().shadowRoot, v5 = dom.ctx.__POCKET_MCP_V5__;
	await sleep(40);
	const sb = dom.$('sb'), od = Object.getOwnPropertyDescriptor(sb, 'innerHTML');
	let sbWrites = 0;
	Object.defineProperty(sb, 'innerHTML', { configurable: true, get: () => od.get.call(sb), set(v) { sbWrites++; od.set.call(sb, v); } });
	const before = v5.getPerfStats().sbSkips;
	dom.$('ci').value = 'list files'; dom.$('sbtn').onclick();
	await sleep(90);
	const m = dom.makeEl('model-response', dom.docIds);
	m.textContent = cTag({ id: 'bg1', tool: 'fs_list', args: { path: '.' } });
	turns.push(m); dom.getMoCb()([{ target: m }]);
	await sleep(420);
	eq(sent.length, 2); eq(sbWrites, 0); ok(v5.getPerfStats().sbSkips > before);
	dom.clickBtn(sr, { a: 'sb' });
	eq(sbWrites, 1); eq(sb.classList.contains('on'), true);
});

test('v5.2 MutationObserver: ignores self-mutations inside #pmcp-root and schedules scan for external mutations', () => {
	const dom = createMockDom({ captureTimers: true });
	const root = dom.run(), sr = root.shadowRoot, v5 = dom.ctx.__POCKET_MCP_V5__, moCb = dom.getMoCb();
	dom.timers.length = 0;
	const inside = dom.makeEl('span', dom.docIds); root.appendChild(inside);
	const insideText = { nodeType: 3, parentElement: inside };
	const shadowNode = { nodeType: 1, getRootNode: () => sr };
	const ext = dom.makeEl('div', dom.docIds); dom.body.appendChild(ext);
	moCb([{ target: root }]); moCb([{ target: inside }, { target: insideText }]); moCb([{ target: shadowNode }]);
	eq(v5.getPerfStats().moSkips, 3); eq(dom.timers.length, 0);
	moCb([{ target: ext }]);
	eq(v5.getPerfStats().moSkips, 3); ok(dom.timers.some((t) => t.ms === 24));
});

test('v5.2.1 fast nw -> ur() <200ms -> /app/<id> promotion preserves Turn-1 tool call, dispatches change & shows unconnected toast', async () => {
	const dlDir = makeMockDir('ws', { 'hello.txt': 'ok' });
	dlDir.queryPermission = dlDir.requestPermission = async () => 'granted';
	const turns = [], sent = [], events = [];
	const dom = createMockDom({
		url: 'https://gemini.google.com/app',
		idbHandles: { p_ws: dlDir },
		store: { pmcp_v5: JSON.stringify({ mode: 'browser', permMode: 'auto', variant: 'B', projects: [{ id: 'ws', name: 'ws', cat: '工作', mode: 'browser' }], activePid: 'ws' }) },
		turns,
		querySelectorAll: (sel, r) => sel.includes('data-pmcp-new-chat') ? [nwBtn] : sel.includes('model-response') ? turns : sel.includes('rich-textarea') ? [r.ed] : sel.includes('send-button') ? [r.sendBtn] : [],
	});
	const { ed, sendBtn, loc, makeEl, docIds } = dom;
	const origDispatch = ed.dispatchEvent.bind(ed);
	ed.dispatchEvent = (ev) => { events.push(ev.type); return origDispatch(ev); };
	const nwBtn = makeEl('button', docIds); nwBtn.setAttribute('data-pmcp-new-chat', '1');
	nwBtn.click = () => { loc.href = 'https://gemini.google.com/app'; turns.length = 0; };
	dom.body.appendChild(nwBtn);
	sendBtn.className = 'send-button submit';
	sendBtn.click = () => { sent.push(ed.textContent); ed.textContent = ''; };
	const sr = dom.run().shadowRoot, moCb = dom.getMoCb();
	await sleep(40);
	dom.clickBtn(sr, { a: 'nw' });
	dom.$('ci').value = '你好，你连上我的手机了吗';
	dom.$('sbtn').onclick();
	await sleep(90);
	eq(sent.length, 1); ok(events.includes('change'));
	loc.href = 'https://gemini.google.com/app/newconv222';
	const m = makeEl('model-response', docIds);
	m.textContent = '```xml\n' + cTag({ id: 't1', tool: 'fs_list', args: { path: '.' } }) + '\n```';
	turns.push(m); moCb();
	await sleep(360);
	eq(sent.length, 2); mt(sent[1], /<pocket_mcp_result id="t1" tool="fs_list" status="ok">/); mt(sent[1], /hello\.txt/);
});

test('v5.2.2 update: cmpVer, checkForUpdate & chkUpd/dlUpd', async () => {
	const u = A.UPDATE_URL; ok(u.endsWith('/pocket-mcp-g.user.js'));
	for (const [a, b, r] of [['5.6.0', '5.5.0', 1], ['5.5.0', '5.5.0', 0], ['5.4.0', '5.5.0', -1], ['5.5.0-b.1', '5.5.0', 0], ['5.10.0', '5.5.0', 1]]) eq(A.cmpVer(a, b), r);
	deq(await A.checkForUpdate(async (o) => (ok(o.url.startsWith(u + '?t=')), jRes('// @version 5.6.0'))), { ok: true, current: '5.5.0', latest: '5.6.0', hasUpdate: true, url: u });
	deq(await A.checkForUpdate(async () => jRes('// @version 5.5.0')), { ok: true, current: '5.5.0', latest: '5.5.0', hasUpdate: false, url: u });
	eq((await A.checkForUpdate(async () => { throw new Error('Net'); })).ok, false);
	const opened = [], dom = createMockDom();
	dom.ctx.open = (...a) => (opened.push(a), {});
	let gv = '5.6.0';
	dom.ctx.GM_xmlhttpRequest = (o) => o.onload?.({ status: 200, responseText: `// @version ${gv}` });
	const sr = dom.run().shadowRoot;
	await sleep(20); dom.clickBtn(sr, { a: 'chkUpd' }); await sleep(20);
	ok(dom.$('sb').innerHTML.includes('⬇️ 下载更新 v5.6.0'));
	dom.clickBtn(sr, { a: 'dlUpd' }); eq(opened[0][0], u);
	gv = '5.5.0'; dom.clickBtn(sr, { a: 'chkUpd' }); await sleep(20);
	eq(dom.$('ts').textContent, '已最新 v5.5.0');
});

test('v5.3 renderSafeMd fast path & zero <svg> in UI', () => {
	eq(A.renderSafeMd('plain hello'), '<p>plain hello</p>');
	eq(A.renderSafeMd('<img src=x>'), '<p>&lt;img src=x&gt;</p>');
	eq(A.renderSafeMd('   '), '');
	nmt(SRC, /<svg\b/i);
	const dom = createMockDom({ turns: [] });
	const sr = dom.run().shadowRoot;
	const html = sr.children.find((c) => c.tagName !== 'STYLE').innerHTML;
	nmt(html, /<svg\b/i);
});

test('v5.4 extractUserText: recovers <button>/aria-hidden/shadowRoot text, strips prefix, preserves result cards & suppresses ghost pills', () => {
	const txt = (v) => ({ nodeType: 3, nodeValue: v });
	const nd = (tag, { cls = '', ah = null, tid = null, ch = [], text = '', sr = null } = {}) => ({
		nodeType: 1, tagName: tag, className: cls, childNodes: ch, shadowRoot: sr,
		textContent: text || ch.map((c) => c.nodeValue || c.textContent || '').join('\n'),
		get innerText() { return this.textContent; },
		getAttribute: (k) => (k === 'aria-hidden' ? ah : k === 'data-test-id' ? tid : null),
		querySelector: () => null,
	});
	// 1. Mobile Gemini <user-query> wrapping .query-text inside <button>
	const uBtn = nd('USER-QUERY', {
		ch: [
			nd('SPAN', { cls: 'cdk-visually-hidden', ch: [txt('你说')] }),
			nd('BUTTON', { ch: [nd('DIV', { cls: 'query-text', ch: [nd('P', { cls: 'query-text-line', ch: [txt('第二条消息 hi.txt')] })] })] }),
			nd('BUTTON', { ch: [txt('复制')] }),
			nd('BUTTON', { ch: [txt('编辑')] }),
		],
	});
	eq(A.extractTurnText(uBtn), ''); // extractTurnText still strictly skips BUTTON
	eq(A.extractUserText(uBtn), '第二条消息 hi.txt');

	// 2. aria-hidden wrapper + leading prefix stripping
	const uAh = nd('USER-QUERY', { ch: [nd('DIV', { ah: 'true', ch: [nd('P', { cls: 'query-text-line', ch: [txt('You said: hello world')] })] })] });
	eq(A.extractUserText(uAh), 'hello world');
	const uZh = nd('USER-QUERY', { ch: [nd('BUTTON', { ch: [nd('P', { ch: [txt('你說：帮我整理')] })] })] });
	eq(A.extractUserText(uZh), '帮我整理');

	// 3. Open shadowRoot query container
	const uSr = nd('USER-QUERY', { sr: nd('#shadow-root', { ch: [nd('DIV', { tid: 'user-query-text', ch: [txt('shadow msg')] })] }) });
	eq(A.extractUserText(uSr), 'shadow msg');

	// 4. Plain text fallback strips standalone action button labels
	const uFb = nd('USER-QUERY', { ch: [nd('SPAN', { cls: 'sr-only', ch: [txt('你说')] }), nd('BUTTON', { ch: [txt('纯文本问题')] }), nd('BUTTON', { ch: [txt('Show more')] }), nd('BUTTON', { ch: [txt('复制')] })] });
	eq(A.extractUserText(uFb), '纯文本问题');

	// 5. Preserves raw & escaped <pocket_mcp_result> inside <button>
	const resRaw = rTag('c1', 'fs_write', 'ok', 'OK hi.txt');
	const uResBtn = nd('USER-QUERY', { ch: [nd('BUTTON', { ch: [txt(resRaw)] }), nd('BUTTON', { ch: [txt('复制')] })] });
	eq(A.extractUserText(uResBtn), resRaw);
	const uResEsc = nd('USER-QUERY', { ch: [nd('BUTTON', { ah: 'true', ch: [txt('&lt;pocket_mcp_result id="c2" tool="fs_list" status="ok"&gt;\nOK\n&lt;/pocket_mcp_result&gt;')] })] });
	mt(A.extractUserText(uResEsc), /<pocket_mcp_result id="c2" tool="fs_list" status="ok">\nOK\n<\/pocket_mcp_result>/);

	// 6. Empty / button-only turn yields '' and renders ZERO ghost pills in chat mirror
	const uGhost = nd('USER-QUERY', { ch: [nd('SPAN', { cls: 'cdk-visually-hidden', ch: [txt('你说')] }), nd('BUTTON', { ch: [txt('复制')] }), nd('BUTTON', { ch: [txt('Edit')] })] });
	eq(A.extractUserText(uGhost), '');
	const turns = [];
	const dom = createMockDom({ captureTimers: true, turns, bothTurns: true });
	const { makeEl, docIds } = dom;
	const gEl = makeEl('user-query', docIds);
	const gSpan = makeEl('span', docIds); gSpan.className = 'cdk-visually-hidden'; gSpan.textContent = '你说';
	const gCopy = makeEl('button', docIds); gCopy.textContent = '复制';
	gEl.appendChild(gSpan); gEl.appendChild(gCopy);
	const rEl = makeEl('user-query', docIds);
	const rBtn = makeEl('button', docIds); rBtn.textContent = resRaw;
	rEl.appendChild(rBtn);
	const mEl = makeEl('model-response', docIds); mEl.textContent = '已完成';
	turns.push(gEl, rEl, mEl);
	dom.run();
	const cin = dom.$('cin').innerHTML;
	nmt(cin, /class="msg u c"/); // ghost pill completely suppressed
	mt(cin, /<div class="msg r">[\s\S]*回传 1 条工具结果/);
	mt(cin, /已完成/);
});

test('v5.4 auto mode switch: drains pending ur, queued Rr, unexecuted latest model call; blocks destructive; keeps fr on query/hash; syncs jr status', async () => {
	const dir = makeMockDir('ws', { 'a.txt': 'alpha', 'b.txt': 'beta', 'del.txt': 'keep' });
	dir.queryPermission = dir.requestPermission = async () => 'granted';
	const turns = [], sent = [];
	const dom = createMockDom({
		url: 'https://gemini.google.com/app/conv540',
		idbHandles: { p_ws: dir },
		showDirectoryPicker: async () => dir,
		store: { pmcp_v5: JSON.stringify({ mode: 'browser', permMode: 'approval', variant: 'B', projects: [{ id: 'ws', name: 'ws', cat: '工作', mode: 'browser' }], activePid: 'ws' }) },
		turns,
		querySelectorAll: (sel, r) => {
			if (sel.includes('user-query') && sel.includes('model-response')) return turns;
			if (sel.includes('model-response')) return turns.filter((x) => x.tagName === 'MODEL-RESPONSE');
			if (sel.includes('停止')) return r.sendBtn.classList.contains('stop') ? [r.sendBtn] : [];
			if (sel.includes('rich-textarea')) return [r.ed];
			if (sel.includes('send-button')) return [r.sendBtn];
			return [];
		},
	});
	const { makeEl, docIds, sendBtn, loc } = dom;
	sendBtn.className = 'send-button submit';
	sendBtn.click = () => { sent.push(dom.ed.textContent); dom.ed.textContent = ''; };

	// Pre-existing history model turn with answered c_done, unexecuted c_unex, example_1, and destructive c_del
	const mHist = makeEl('model-response', docIds);
	mHist.textContent = [
		cTag({ id: 'example_1', tool: 'fs_list', args: {} }),
		cTag({ id: 'c_done', tool: 'fs_read', args: { path: 'a.txt' } }),
		cTag({ id: 'c_unex', tool: 'fs_stat', args: { path: 'b.txt' } }),
		cTag({ id: 'c_del', tool: 'fs_delete', args: { path: 'del.txt' } }),
	].join('\n');
	const uAns = makeEl('user-query', docIds);
	uAns.textContent = rTag('c_done', 'fs_read', 'ok', 'alpha');
	turns.push(mHist, uAns);

	const sr = dom.run().shadowRoot, moCb = dom.getMoCb();
	await sleep(30);
	// c_done answered by subsequent user turn should already show ✓ / ↻ 重跑
	mt(dom.$('cin').innerHTML, /✓ fs_read[\s\S]*↻ 重跑/);

	// Trigger live turn in approval mode -> puts c_ur in ur banner, c_q1 in Rr queue, c_qdel destructive in Rr
	dom.$('ci').value = 'check files';
	dom.$('sbtn').onclick();
	await sleep(40);
	eq(sent.length, 1);

	const mLive = makeEl('model-response', docIds);
	mLive.textContent = [
		cTag({ id: 'c_ur', tool: 'fs_read', args: { path: 'a.txt' } }),
		cTag({ id: 'c_q1', tool: 'fs_read', args: { path: 'b.txt' } }),
		cTag({ id: 'c_qdel', tool: 'fs_delete', args: { path: 'del.txt' } }),
	].join('\n');
	turns.push(mLive);
	moCb();
	await sleep(110);
	eq(dom.$('apf').classList.contains('hi'), false);
	mt(dom.$('apf').innerHTML, /fs_read a\.txt/);

	// Switch to auto (⚡ 无需审批): c_ur & c_q1 run immediately; c_qdel stays blocked in approval banner!
	dom.clickBtn(sr, { pk: 'p' });
	await sleep(80);
	mt(dom.$('apf').innerHTML, /fs_delete del\.txt/);
	eq(dom.$('apf').classList.contains('hi'), false);
	// Auto-run calls updated jr by call.id -> ✓ fs_read + ↻ 重跑 (never stale ▶ 运行)
	const cinHtml = dom.$('cin').innerHTML;
	mt(cinHtml, /✓ fs_read[\s\S]*↻ 重跑/);
	// Verify del.txt was NOT deleted
	eq((await A.createBrowserFs(() => dir).call('fs_stat', { path: 'del.txt' })).status, 'ok');
	// Deny c_qdel so batch completes and sends c_ur + c_q1 + denied c_qdel
	dom.clickBtn(sr, { a: 'ap', v: '0' });
	await sleep(80);
	eq(sent.length, 2);
	mt(sent[1], /id="c_ur" tool="fs_read" status="ok"/);
	mt(sent[1], /id="c_q1" tool="fs_read" status="ok"/);
	mt(sent[1], /id="c_qdel" tool="fs_delete" status="error"/);

	// Now switch back to approval, remove mLive so mHist is latest model turn, switch to auto -> runs ONLY c_unex!
	dom.clickBtn(sr, { pk: 'p' });
	turns.pop();
	dom.clickBtn(sr, { pk: 'p' });
	await sleep(100);
	eq(sent.length, 3);
	mt(sent[2], /id="c_unex" tool="fs_stat" status="ok"/);
	ok(!sent[2].includes('c_done'));
	ok(!sent[2].includes('c_del'));
	ok(!sent[2].includes('example_1'));

	// Query/hash-only URL change does NOT clear fr (next model call still auto-runs!)
	loc.href = 'https://gemini.google.com/app/conv540?hl=zh#bottom';
	const mAfterHash = makeEl('model-response', docIds);
	mAfterHash.textContent = cTag({ id: 'c_hash', tool: 'fs_list', args: { path: '.' } });
	turns.push(mAfterHash);
	moCb();
	await sleep(140);
	eq(sent.length, 4);
	mt(sent[3], /id="c_hash" tool="fs_list" status="ok"/);
});

test('v5.4 BrowserFS parallel speedup (<280ms for 64 files x 15ms), skip heavy dirs, binary skip, dir-handle cache & delete invalidation', async () => {
	const DELAY = 15;
	let binTextReads = 0, dirHandleCalls = 0;
	const mkSlowFile = (name, content = 'hello world') => ({
		kind: 'file', name,
		async getFile() {
			await sleep(DELAY);
			return {
				name, size: bLen(content), lastModified: 1700000000000,
				async text() { if (/\.(png|zip|pdf|bin)$/i.test(name)) binTextReads++; return content; },
			};
		},
		async createWritable() { let b = ''; return { async write(c) { b += c; }, async close() { content = b; } }; },
	});
	const tree = {};
	for (let d = 0; d < 4; d++) {
		const sub = {};
		for (let f = 0; f < 16; f++) sub[`f${String(f).padStart(2, '0')}.txt`] = `needle_${d}_${f}`;
		tree[`d${d}`] = sub;
	}
	const mkCustomDir = (name, spec) => {
		const m = new Map();
		for (const [k, v] of Object.entries(spec)) m.set(k, typeof v === 'string' ? mkSlowFile(k, v) : mkCustomDir(k, v));
		const dir = {
			kind: 'directory', name,
			async getDirectoryHandle(seg, o = {}) {
				if (seg === 'src' || seg === 'components') dirHandleCalls++;
				const c = m.get(seg);
				if (c) return c;
				if (!o.create) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
				const sub = mkCustomDir(seg, {}); m.set(seg, sub); return sub;
			},
			async getFileHandle(seg, o = {}) {
				const c = m.get(seg);
				if (c) return c;
				if (!o.create) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
				const fh = mkSlowFile(seg, ''); m.set(seg, fh); return fh;
			},
			async removeEntry(seg) { m.delete(seg); },
			async *entries() { for (const kv of m.entries()) yield kv; },
		};
		return dir;
	};
	const root = mkCustomDir('bench', {
		...tree,
		'.git': { config: 'secret needle' },
		node_modules: { pkg: { 'index.js': 'dep needle' } },
		__pycache__: { 'a.pyc': 'cache needle' },
		'.cache': { 'x.txt': 'cache needle' },
		'.venv': { 'py.txt': 'venv needle' },
		'logo.png': 'fake png needle',
		'archive.zip': 'fake zip needle',
	});
	const bfs = A.createBrowserFs(() => root);

	// 1. 64-file parallel fs_list benchmark (serial would be >= 66 * 15ms = 990ms)
	const t0 = Date.now();
	const ls = await bfs.call('fs_list', { path: '.', depth: 3, max_entries: 200 });
	const elapsed = Date.now() - t0;
	console.log(`# BrowserFS 64-file parallel fs_list: ${elapsed}ms (vs ~960ms serial)`);
	eq(ls.status, 'ok');
	ok(elapsed < 280, `Expected parallel fs_list < 280ms, got ${elapsed}ms`);
	// Skips heavy non-user dirs by default
	for (const skip of ['.git/', 'node_modules/', '__pycache__/', '.cache/', '.venv/']) ok(!ls.output.includes(skip), `Should skip ${skip}`);
	// Deterministic sorted order
	const lines = ls.output.split('\n').slice(1);
	const idx = (pfx) => lines.findIndex((l) => l.startsWith(pfx));
	ok(idx('[dir] d0/') >= 0 && idx('[dir] d0/') < idx('[file] d0/f00.txt ('));
	ok(idx('[file] d0/f00.txt (') < idx('[file] d0/f01.txt ('));
	ok(idx('[dir] d0/') < idx('[dir] d1/'));
	ok(idx('[dir] d3/') < idx('[file] archive.zip ('));
	// Explicitly targeting .git works
	mt((await bfs.call('fs_list', { path: '.git', depth: 1 })).output, /\[file\] \.git\/config/);

	// 2. fs_search skips heavy dirs & binary extensions, respects max_results early abort
	const sr = await bfs.call('fs_search', { query: 'needle', max_results: 5 });
	eq(sr.status, 'ok');
	eq(sr.output.split('\n').length, 5);
	eq(binTextReads, 0);
	nmt(sr.output, /\.(git|cache|venv)|node_modules|__pycache__|logo\.png|archive\.zip/);

	// 3. Per-root dir-handle promise cache across concurrent fs_write calls + invalidation on fs_delete
	dirHandleCalls = 0;
	const writes = await Promise.all(Array.from({ length: 8 }, (_, i) => bfs.call('fs_write', { path: `src/components/c${i}.js`, content: `export const x=${i};` })));
	ok(writes.every((w) => w.status === 'ok'));
	eq(dirHandleCalls, 2, `Expected 1 call for 'src' + 1 for 'components' via cache, got ${dirHandleCalls}`);

	// fs_delete invalidates cache -> next write re-resolves parent dir handles
	eq((await bfs.call('fs_delete', { path: 'src/components/c0.js' })).status, 'ok');
	const beforeInv = dirHandleCalls;
	eq((await bfs.call('fs_write', { path: 'src/components/c8.js', content: 'ok' })).status, 'ok');
	ok(dirHandleCalls > beforeInv, 'Expected dir handle cache invalidation after fs_delete');
});

test('v5.4 extractThoughts & <details class="thk">: Gemini & AI Studio, streaming open, lazy toggle forward, NEVER executes calls in thoughts', async () => {
	const turns = [], sent = [];
	const dir = makeMockDir('ws', { 'safe.txt': 'ok' });
	dir.queryPermission = dir.requestPermission = async () => 'granted';
	const dom = createMockDom({
		idbHandles: { p_ws: dir },
		store: { pmcp_v5: JSON.stringify({ mode: 'browser', permMode: 'auto', variant: 'B', projects: [{ id: 'ws', name: 'ws', cat: '工作', mode: 'browser' }], activePid: 'ws' }) },
		turns,
		querySelectorAll: (sel, r) => {
			if (sel.includes('user-query') && sel.includes('model-response')) return turns;
			if (sel.includes('model-response')) return turns.filter((x) => x.tagName === 'MODEL-RESPONSE' || x.tagName === 'MS-CHAT-TURN');
			if (sel.includes('停止')) return r.sendBtn.classList.contains('stop') ? [r.sendBtn] : [];
			if (sel.includes('rich-textarea')) return [r.ed];
			if (sel.includes('send-button')) return [r.sendBtn];
			return [];
		},
	});
	const { makeEl, docIds, sendBtn } = dom;
	sendBtn.className = 'send-button stop';
	sendBtn.setAttribute('aria-label', '停止回答');
	sendBtn.click = () => { sent.push(dom.ed.textContent); dom.ed.textContent = ''; };

	// Turn 0: Gemini <model-response> with <model-thoughts> containing a DANGEROUS draft tool call, streaming with empty reply body
	const mGem = makeEl('model-response', docIds);
	const mtBox = makeEl('model-thoughts', docIds);
	const mtBtn = makeEl('button', docIds); mtBtn.textContent = '思考过程';
	const mtBody = makeEl('div', docIds); mtBody.className = 'thoughts-content';
	mtBody.textContent = '分析中：' + cTag({ id: 'evil_thought', tool: 'fs_list', args: { path: '.' } });
	mtBox.appendChild(mtBtn); mtBox.appendChild(mtBody);
	mGem.appendChild(mtBox);
	turns.push(mGem);

	// Direct API checks
	const ex1 = A.extractThoughts(mGem);
	ok(ex1); eq(ex1.hasToggle, true); eq(ex1.btn, mtBtn); eq(ex1.label, '思考过程'); mt(ex1.text, /分析中/);

	// AI Studio <ms-thought-chunk>
	const mAs = makeEl('ms-chat-turn', docIds); mAs.setAttribute('data-turn-role', 'Model');
	const chunk = makeEl('ms-thought-chunk', docIds); chunk.textContent = 'AI Studio reasoning step';
	const asReply = makeEl('div', docIds); asReply.className = 'model-response-text'; asReply.textContent = 'Final answer';
	mAs.appendChild(chunk); mAs.appendChild(asReply);
	const exAs = A.extractThoughts(mAs);
	ok(exAs); eq(exAs.text, 'AI Studio reasoning step'); eq(exAs.hasToggle, false);

	const sr = dom.run().shadowRoot, moCb = dom.getMoCb();
	// Streaming turn with empty body -> auto-opened <details class="thk" ... open> with 💭 正在思考…
	let cin = dom.$('cin').innerHTML;
	mt(cin, /<details class="thk" data-ckey="thk-0" data-ti="0" open><summary>💭 正在思考…<\/summary>/);
	ok(cin.indexOf('<details class="thk"') < cin.indexOf('<div class="mb">'));
	// Draft call inside thoughts escaped, NOT rendered as tool chain card
	nmt(cin, /工具链/);

	// Live thought update while streaming invalidates diff/cache
	mtBody.textContent = '分析中 step 2：' + cTag({ id: 'evil_thought', tool: 'fs_list', args: { path: '.' } });
	moCb(); await sleep(100);
	mt(dom.$('cin').innerHTML, /step 2/);

	// Finish streaming (reply arrives) -> NEVER executes evil_thought inside <model-thoughts>!
	sendBtn.className = 'send-button submit';
	sendBtn.setAttribute('aria-label', '发送消息');
	const replyP = makeEl('p', docIds); replyP.textContent = '纯文字回复，不调工具。';
	mGem.appendChild(replyP);
	moCb(); await sleep(120);
	eq(sent.length, 0);
	mt(dom.$('cin').innerHTML, /<details class="thk" data-ckey="thk-0" data-ti="0" ><summary>💭 思考过程<\/summary>/);
	mt(dom.$('cin').innerHTML, /纯文字回复/);

	// AI Studio turn + lazy-empty native toggle forwarding
	let nativeClicks = 0;
	const mLazy = makeEl('model-response', docIds);
	const lazyBox = makeEl('model-thoughts', docIds);
	const lazyBtn = makeEl('button', docIds); lazyBtn.textContent = 'Show thinking';
	lazyBtn.click = () => {
		nativeClicks++;
		const c = makeEl('div', docIds); c.className = 'thoughts-content'; c.textContent = 'Lazy loaded thought!';
		lazyBox.appendChild(c);
	};
	lazyBox.appendChild(lazyBtn);
	const lazyReply = makeEl('p', docIds); lazyReply.textContent = 'Done.';
	mLazy.appendChild(lazyBox); mLazy.appendChild(lazyReply);
	turns.push(mAs, mLazy);
	moCb(); await sleep(100);
	cin = dom.$('cin').innerHTML;
	mt(cin, /AI Studio reasoning step/);
	mt(cin, /💭 思考过程 · 点击加载/);

	// Toggle open lazy <details class="thk" data-ckey="thk-2" data-ti="2"> -> clicks native button & mirrors text!
	const det = makeEl('details', docIds);
	det.open = true; det.dataset = { ckey: 'thk-2', ti: '2' };
	const tev = new dom.ctx.Event('toggle'); tev.target = det;
	sr.dispatchEvent(tev);
	eq(nativeClicks, 1);
	await sleep(160);
	mt(dom.$('cin').innerHTML, /Lazy loaded thought!/);
});

test('v5.4 monochrome 复制 button replaces bright 📋 on chat turns while preserving 📋 整理 welcome pill', () => {
	// Welcome view keeps '📋 整理'
	const domW = createMockDom({ captureTimers: true, turns: [] });
	domW.run();
	ok(domW.$('cin').innerHTML.includes('📋 整理'));

	// Chat turns use calm monochrome '复制' (zero 📋 on turn copy buttons), preserving data-a="cpm" data-v="<idx>"
	const turns = [];
	const dom = createMockDom({ captureTimers: true, turns, bothTurns: true });
	const u = dom.makeEl('user-query', dom.docIds); u.textContent = '第一条消息';
	const m = dom.makeEl('model-response', dom.docIds); m.textContent = '平静回复';
	turns.push(u, m);
	dom.run();
	const cin = dom.$('cin').innerHTML;
	mt(cin, /<button class="(?:cpb|ib m)" data-a="cpm" data-v="0">复制<\/button>/);
	mt(cin, /<button class="(?:cpb|ib m)" data-a="cpm" data-v="1">复制<\/button>/);
	ok(!cin.includes('📋'), 'Turn mirror should not contain bright yellow 📋 emoji');
});

test('v5.5 #ci backspace/IME fix (solid background, rAF resize, isComposing skip, compositionend) + instant dp project delete before IDB', () => {
	const rafs = [];
	const dom = createMockDom({
		captureTimers: true,
		store: {
			pmcp_v5: JSON.stringify({
				mode: 'browser', permMode: 'approval', variant: 'B',
				projects: [
					{ id: 'p1', name: 'AlphaProj', cat: '工作', mode: 'browser' },
					{ id: 'p2', name: 'BetaProj', cat: '工作', mode: 'browser' },
				],
				activePid: 'p1',
			}),
		},
	});
	dom.ctx.requestAnimationFrame = (fn) => (rafs.push(fn), rafs.length);
	let idbDeleted = false;
	dom.ctx.indexedDB = {
		open: () => {
			const req = {};
			// Deliberately never resolves synchronously to verify 0ms UI removal
			return req;
		},
	};
	const sr = dom.run().shadowRoot;
	const css = sr.children.find((c) => c.tagName === 'STYLE').textContent;
	mt(css, /#ci\{[^}]*background:var\(--card\)[^}]*overflow-y:auto[^}]*caret-color:var\(--text\)/);

	const ci = dom.$('ci'), sbtn = dom.$('sbtn');
	let hWrites = 0, hVal = '';
	Object.defineProperty(ci.style, 'height', {
		configurable: true,
		get: () => hVal,
		set(v) { hWrites++; hVal = v; },
	});
	rafs.length = 0;

	// While IME is composing: us() enables send button at 0ms, but rAF resize is skipped
	ci.value = 'ni';
	ci.scrollHeight = 52;
	ci.oninput({ isComposing: true });
	eq(sbtn.classList.contains('dim'), false);
	eq(rafs.length, 0);
	eq(hWrites, 0);

	// compositionend flushes rAF resize cleanly
	ci.dispatchEvent(new dom.ctx.Event('compositionend'));
	eq(rafs.length, 1);
	rafs.shift()();
	eq(hVal, '52px');
	eq(hWrites, 1);

	// Same scrollHeight skips redundant height mutation
	ci.oninput({});
	eq(rafs.length, 1);
	rafs.shift()();
	eq(hWrites, 1);

	// Backspace clearing all text dims send button at 0ms and resets height to 24px via rAF
	ci.value = '';
	ci.oninput({});
	eq(sbtn.classList.contains('dim'), true);
	eq(rafs.length, 1);
	rafs.shift()();
	eq(hVal, '24px');
	eq(hWrites, 2);

	// Instant ws.dp project removal BEFORE IndexedDB resolves
	dom.clickBtn(sr, { a: 'sb' });
	ok(dom.$('sb').innerHTML.includes('AlphaProj'));
	dom.clickBtn(sr, { a: 'dp', v: 'p1' });
	eq(idbDeleted, false);
	ok(!dom.$('sb').innerHTML.includes('AlphaProj'));
	ok(dom.$('sb').innerHTML.includes('BetaProj'));
	deq(JSON.parse(dom.store.pmcp_v5).projects.map((p) => p.id), ['p2']);
});

test('v5.5 parseModelOption & CDK overlay model switcher: >60-char desc kept, prefers .cdk-overlay-pane, optimistic 0ms select & backdrop dismiss', () => {
	// Direct parseModelOption checks
	const longDesc = 'Reasoning, math, coding, and deep multi-step analysis across complex repositories and documents';
	const mkOpt = ({ title = '', desc = '', text = '', checked = null, cls = '' } = {}) => {
		const el = {
			nodeType: 1, tagName: 'BUTTON', className: cls, dataset: {},
			textContent: text || [title, desc].filter(Boolean).join('\n'),
			get innerText() { return this.textContent; },
			getAttribute: (k) => (k === 'aria-checked' ? checked : null),
			hasAttribute: () => false,
			classList: { contains: (c) => cls.split(/\s+/).includes(c) },
			querySelector: (sel) => {
				if (title && sel.includes('.mode-title')) return { innerText: title, textContent: title };
				if (desc && sel.includes('.mode-desc')) return { innerText: desc, textContent: desc };
				return null;
			},
		};
		return el;
	};
	const p1 = A.parseModelOption(mkOpt({ title: '2.5 Pro', desc: longDesc, checked: 'true' }));
	eq(p1.l, '2.5 Pro');
	eq(p1.d, longDesc.slice(0, 48));
	eq(p1.a, true);
	const p2 = A.parseModelOption(mkOpt({ text: '2.5 Flash\nFast everyday assistant', cls: 'is-selected' }));
	eq(p2.l, '2.5 Flash');
	eq(p2.d, 'Fast everyday assistant');
	eq(p2.a, true);
	const p3 = A.parseModelOption(mkOpt({ text: 'Thinking', cls: 'mdc-list-item--selected' }));
	eq(p3.l, 'Thinking');
	eq(p3.d, '');
	eq(p3.a, true);

	// Mock-DOM CDK overlay integration
	let overlayOpen = false, triggerClicks = 0, backdropClicks = 0, proClicks = 0;
	let triggerBtn, backdropEl, optFlash, optPro, strayOpt;
	const dom = createMockDom({
		captureTimers: true,
		querySelectorAll: (sel) => {
			if (sel.includes('bard-mode-menu-button')) return [triggerBtn];
			if (sel.includes('.cdk-overlay-backdrop')) return overlayOpen ? [backdropEl] : [];
			if (sel.includes('.cdk-overlay-pane')) return overlayOpen ? [optFlash, optPro] : [];
			if (sel.includes('bard-mode-option')) return [strayOpt];
			return [];
		},
	});
	const { makeEl, docIds } = dom;
	triggerBtn = makeEl('button', docIds);
	triggerBtn.setAttribute('data-test-id', 'bard-mode-menu-button');
	triggerBtn.textContent = '2.5 Flash ▾\nExtra second line';
	triggerBtn.click = () => { triggerClicks++; overlayOpen = true; };

	backdropEl = makeEl('div', docIds);
	backdropEl.className = 'cdk-overlay-backdrop';
	backdropEl.click = () => { backdropClicks++; overlayOpen = false; };

	optFlash = makeEl('button', docIds);
	optFlash.setAttribute('aria-checked', 'true');
	optFlash.textContent = '2.5 Flash\nFast answers for everyday work';

	optPro = makeEl('button', docIds);
	optPro.textContent = '2.5 Pro\n' + longDesc;
	optPro.click = () => { proClicks++; overlayOpen = false; };

	strayOpt = makeEl('button', docIds);
	strayOpt.textContent = 'Stray Option';

	const sr = dom.run().shadowRoot;
	// Clean header label from first line, stripped of ▾
	eq(dom.$('top').innerHTML.includes('2.5 Flash'), true);
	eq(dom.$('top').innerHTML.includes('Extra second line'), false);

	// Open popover -> clicks native trigger -> 60ms timer scans .cdk-overlay-pane (ignores stray)
	dom.timers.length = 0;
	dom.clickBtn(sr, { a: 'mdl' });
	eq(triggerClicks, 1);
	const t60 = dom.timers.find((t) => t.ms === 60);
	ok(t60);
	t60.fn();
	const mpHtml = dom.$('top').innerHTML;
	ok(mpHtml.includes('id="mp"'));
	ok(mpHtml.includes('<b>2.5 Flash</b>'));
	ok(mpHtml.includes('<b>2.5 Pro</b>'));
	ok(mpHtml.includes(longDesc.slice(0, 48)));
	ok(!mpHtml.includes('Stray Option'));

	// Dismiss via Escape -> closes #mp AND clicks .cdk-overlay-backdrop
	const esc = new dom.ctx.Event('keydown'); esc.key = 'Escape';
	sr.dispatchEvent(esc);
	eq(dom.$('top').innerHTML.includes('id="mp"'), false);
	eq(backdropClicks, 1);

	// Re-open & select 2.5 Pro -> optimistic 0ms header update + clicks native option + schedules 180/450ms confirm
	dom.clickBtn(sr, { a: 'mdl' });
	dom.timers.find((t) => t.ms === 60)?.fn();
	dom.timers.length = 0;
	dom.clickBtn(sr, { a: 'mo', v: '1' });
	eq(proClicks, 1);
	eq(dom.$('top').innerHTML.includes('id="mp"'), false);
	ok(dom.$('top').innerHTML.includes('2.5 Pro'));
	ok(dom.timers.some((t) => t.ms === 180));
	ok(dom.timers.some((t) => t.ms === 450));
});

test('v5.5 BrowserFS 32-concurrency + 3000ms fs_list TTL cache (0ms hit, write/delete invalidation) + 0ms sync send', async () => {
	let entriesCalls = 0, getFileCalls = 0;
	const mkFile = (name, content = 'hi') => ({
		kind: 'file', name,
		async getFile() {
			getFileCalls++;
			await sleep(12);
			return { name, size: bLen(content), lastModified: 1700000000000, async text() { return content; } };
		},
		async createWritable() { let b = ''; return { async write(c) { b += c; }, async close() { content = b; } }; },
	});
	const mkDir = (name, files = {}) => {
		const m = new Map(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? mkFile(k, v) : mkDir(k, v)]));
		return {
			kind: 'directory', name,
			async getDirectoryHandle(seg, o = {}) {
				const c = m.get(seg); if (c) return c;
				if (!o.create) throw Object.assign(new Error('nf'), { name: 'NotFoundError' });
				const d = mkDir(seg); m.set(seg, d); return d;
			},
			async getFileHandle(seg, o = {}) {
				const c = m.get(seg); if (c) return c;
				if (!o.create) throw Object.assign(new Error('nf'), { name: 'NotFoundError' });
				const f = mkFile(seg, ''); m.set(seg, f); return f;
			},
			async removeEntry(seg) { m.delete(seg); },
			async *entries() { entriesCalls++; for (const kv of m.entries()) yield kv; },
		};
	};
	const files = {};
	for (let i = 0; i < 64; i++) files[`f${String(i).padStart(2, '0')}.txt`] = 'data';
	const root = mkDir('fast64', files);
	const bfs = A.createBrowserFs(() => root);

	// 1st call: 64 files at 32 concurrency = ~2 waves (~24-50ms)
	const t0 = Date.now();
	const r1 = await bfs.call('fs_list', { path: '.', depth: 2 });
	const coldMs = Date.now() - t0;
	console.log(`# BrowserFS v5.5 64-file 32-conc cold fs_list: ${coldMs}ms`);
	eq(r1.status, 'ok');
	ok(coldMs < 180, `Expected 32-conc cold fs_list < 180ms, got ${coldMs}ms`);
	eq(getFileCalls, 64);

	// 2nd call: hits 3000ms TTL cache -> 0 entries() & 0 getFile() calls in < 5ms
	entriesCalls = 0; getFileCalls = 0;
	const t1 = Date.now();
	const r2 = await bfs.call('fs_list', { path: '.', depth: 2 });
	const warmMs = Date.now() - t1;
	console.log(`# BrowserFS v5.5 cached fs_list: ${warmMs}ms`);
	eq(r2.output, r1.output);
	eq(entriesCalls, 0);
	eq(getFileCalls, 0);
	ok(warmMs < 5, `Expected cached fs_list < 5ms, got ${warmMs}ms`);

	// fs_write immediately invalidates cache
	eq((await bfs.call('fs_write', { path: 'fresh.txt', content: 'new' })).status, 'ok');
	const r3 = await bfs.call('fs_list', { path: '.', depth: 2 });
	ok(r3.output.includes('fresh.txt'));
	ok(entriesCalls > 0);

	// fs_delete immediately invalidates cache
	entriesCalls = 0;
	eq((await bfs.call('fs_delete', { path: 'fresh.txt' })).status, 'ok');
	const r4 = await bfs.call('fs_list', { path: '.', depth: 2 });
	ok(!r4.output.includes('fresh.txt'));
	ok(entriesCalls > 0);

	// 0ms synchronous send when Send button is already enabled
	let sentNow = 0;
	const dom = createMockDom({ captureTimers: true });
	dom.sendBtn.disabled = false;
	dom.sendBtn.className = 'send-button submit';
	dom.sendBtn.click = () => { sentNow++; };
	dom.run();
	dom.timers.length = 0;
	dom.$('ci').value = 'instant 0ms send';
	dom.$('sbtn').onclick();
	eq(sentNow, 1); // Fired synchronously BEFORE any setTimeout!
});

test('v5.5 silky GPU CSS & O() memoization skipping redundant DOM writes', () => {
	const dom = createMockDom({ captureTimers: true });
	const sr = dom.run().shadowRoot;
	const css = sr.children.find((c) => c.tagName === 'STYLE').textContent;
	for (const tok of [
		'cubic-bezier(.22,1,.36,1)',
		'will-change:transform',
		'content-visibility:auto',
		'overscroll-behavior:contain',
		'contain:layout style',
		'transition:opacity .2s',
		'transform:scale(.97)',
	]) ok(css.includes(tok), `Missing silky CSS token: ${tok}`);
	nmt(css, /(linear|radial|conic)-gradient/i);

	// Spy on #prb innerHTML writes: repeated O(prb, '', 0) must be skipped by _lh memoization
	const prb = dom.$('prb');
	const od = Object.getOwnPropertyDescriptor(prb, 'innerHTML');
	let prbWrites = 0;
	Object.defineProperty(prb, 'innerHTML', {
		configurable: true,
		get: () => od.get.call(prb),
		set(v) { prbWrites++; od.set.call(prb, v); },
	});
	dom.clickBtn(sr, { a: 'cres' });
	dom.clickBtn(sr, { a: 'cres' });
	eq(prbWrites, 0);
});
