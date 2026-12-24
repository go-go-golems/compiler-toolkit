// reader/play.js: the playgrounds. Each is a page over the book at #play-<id>, mounted from play/<id>.js, which exports
// meta and mount(el, api, params). The api gives it controls, an editor, pictures, and the book's own modules, either as they
// are or with some of their source replaced by the reader's (sandbox).
{
const BOOK = JSON.parse(document.getElementById('book').textContent), MD = window.KilnMD, esc = MD.esc;
/* ---------- modules ---------- */
function loader(overrides = {}, tick = null) {
  const cache = new Map();
  const req = (name) => {
    const id = name.replace(/^book:/, ''); if (id === 'lib/ctk') return window.CTK; if (cache.has(id)) return cache.get(id).exports;
    const src = overrides[id] ?? BOOK.libs[id] ?? BOOK.sketches[id]?.src ?? BOOK.plays[id]?.src; if (src == null) throw new Error(`there is no module ${name}`);
    const module = { exports: {} }; cache.set(id, module);
    new Function('module', 'exports', 'require', '__tick', src + `\n//# sourceURL=book/${id}.js`)(module, module.exports, req, tick || (() => true)); return module.exports;
  };
  return req;
}
const book = loader(), { guard, ticker } = book('book:lib/guard');
// the text between //#region name and //#endregion in a library, and the library with that text replaced
const find = (lib, name) => { const src = BOOK.libs[lib], m = src.match(new RegExp(`^([ \\t]*//#region ${name}[ \\t]*\\n)([\\s\\S]*?)^[ \\t]*//#endregion`, 'm')); if (!m) throw new Error(`no region ${name} in ${lib}`); return [m.index + m[1].length, m.index + m[1].length + m[2].length]; };
const region = (lib, name) => { const [a, b] = find(lib, name); return BOOK.libs[lib].slice(a, b).trimEnd(); };
function sandbox(edits = []) {                                          // edits: [{ lib, name, text }]
  const over = {}, tick = ticker(4e7); for (const lib of new Set(edits.map((e) => e.lib))) { const es = edits.filter((e) => e.lib === lib).map((e) => ({ at: find(lib, e.name), text: e.text })).sort((a, b) => b.at[0] - a.at[0]); let s = BOOK.libs[lib]; for (const { at: [a, b], text } of es) s = s.slice(0, a) + guard(text) + '\n' + s.slice(b); over[lib] = s; }
  const req = loader(over, tick); req.tick = tick; return req;
}
/* ---------- small pieces of page ---------- */
const h = (tag, attrs = {}, ...kids) => {
  const [t, ...cls] = tag.split('.'), el = document.createElement(t || 'div'); if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) if (v == null || v === false) continue; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'html') el.innerHTML = v; else if (k === 'style') el.style.cssText = v; else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid)); return el;
};
const kidsOf = (kids) => kids.flat(Infinity).filter((k) => k != null && k !== false), put = (el, ...kids) => el.replaceChildren(...kidsOf(kids)), add = (el, ...kids) => el.append(...kidsOf(kids));   // null and false are left out
const svg = (w, hh, inner, cls = '') => { const d = h('div.pg-svg' + (cls ? '.' + cls : '')); d.innerHTML = `<svg viewBox="0 0 ${w} ${hh}" width="${w}" role="img">${inner}</svg>`; return d; };
const text = (x, y, s, o = {}) => `<text x="${x}" y="${y}"${o.end ? ' text-anchor="end"' : o.mid ? ' text-anchor="middle"' : ''} class="${o.cls || ''}"${o.size ? ` font-size="${o.size}"` : ''}>${esc(String(s))}</text>`;
let ids = 0;
function editor({ value = '', rows = 14, label = 'code', lang = 'js', onChange = () => {}, run = null }) {
  const ta = h('textarea', { spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', 'aria-label': label }), pre = h('pre', { 'aria-hidden': 'true' }), gut = h('div.gutter-in'), ann = h('div.pg-ann', { 'aria-hidden': 'true' }), foot = h('div.pg-foot', { role: 'status' }), el = h('div.pg-ed', {}, h('div.ed', { style: `height:${rows * 18 + 26}px` }, h('div.gutter', {}, gut), h('div.code', {}, pre, ann, ta)), foot);
  let errLine = null, notes = [];
  const paint = () => { const lines = lang === 'js' ? MD.highlightLines(ta.value) : ta.value.split('\n').map((l) => esc(l).replace(/((?:\/\/|#).*)$/, '<span class="tk-c">$1</span>').replace(/\b(input|weight|ret|matmul|add|relu|transpose)\b/g, '<span class="tk-k">$1</span>')); pre.innerHTML = lines.map((l, i) => (errLine === i + 1 ? `<span class="err-line">${l || ' '}</span>` : l)).join('\n') + '\n'; gut.innerHTML = lines.map((_, i) => `<div${errLine === i + 1 ? ' class="err"' : ''}>${i + 1}</div>`).join(''); ann.innerHTML = lines.map((_, i) => `<div${notes[i]?.bad ? ' class="bad"' : ''}>${notes[i] ? `<span>${esc(notes[i].text ?? notes[i])}</span>` : ''}</div>`).join(''); sync(); };
  const sync = () => { pre.style.transform = `translate(${-ta.scrollLeft}px,${-ta.scrollTop}px)`; gut.style.transform = ann.style.transform = `translateY(${-ta.scrollTop}px)`; };
  ta.addEventListener('scroll', sync); ta.addEventListener('input', () => { errLine = null; paint(); onChange(ta.value); });
  ta.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && run) { e.preventDefault(); run(); } else if (e.key === 'Tab' && !e.shiftKey && !ta.dataset.leave) { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); } else if (e.key === 'Escape') { ta.dataset.leave = '1'; } else delete ta.dataset.leave; });   // Escape, then Tab, leaves the editor
  ta.value = value; paint();
  return { el, focus: () => ta.focus(), get value() { return ta.value; }, set value(v) { ta.value = v; errLine = null; notes = []; foot.textContent = ''; paint(); }, mark(line, msg) { errLine = line; foot.textContent = msg ? (line ? `line ${line}: ` : '') + msg : ''; foot.classList.toggle('bad', !!msg); paint(); }, notes(list) { notes = list; paint(); } };
}
const select = (label, options, value, on) => { const s = h('select', { onchange: () => on(s.value) }, options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: String(v), selected: String(v) === String(value) }, t); })); const el = h('label.pg-ctl', {}, label && h('span', {}, label), s); el.set = (v) => { s.value = v; }; return el; };
const slider = (label, { min, max, step = 1, value, fmt = (v) => v }, on) => { const out = h('output', {}, fmt(value)), inp = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), oninput: () => { out.textContent = fmt(+inp.value); paint(); on(+inp.value); } }), paint = () => inp.style.setProperty('--pct', `${100 * (inp.value - min) / (max - min || 1)}%`); paint(); const el = h('label.pg-ctl.pg-range.prow', {}, h('span', {}, label), out, inp); el.set = (v) => { inp.value = v; out.textContent = fmt(+inp.value); paint(); }; return el; };
const check = (label, value, on) => { const i = h('input', { type: 'checkbox', checked: value, onchange: () => on(i.checked) }), el = h('label.pg-ctl.pg-check', {}, i, h('span', {}, label)); el.set = (v) => { i.checked = v; }; return el; };
const button = (label, on, { primary = false, title } = {}) => h('button.btn.sm' + (primary ? '.primary' : ''), { type: 'button', onclick: on, title }, label);
const panel = (title, ...kids) => h('section.pg-panel', {}, title && h('h3', {}, title), ...kids);
const table = (head, rows, cls = '') => h('table.pg-table' + (cls ? '.' + cls : ''), {}, head && h('thead', {}, h('tr', {}, head.map((c) => h('th', {}, c)))), h('tbody', {}, rows.map((r) => h('tr', { class: r.cls }, (r.cells || r).map((c) => h('td', { class: typeof c === 'number' ? 'num' : null }, c?.nodeType ? c : typeof c === 'number' ? c.toLocaleString('en') : c ?? ''))))));
// rows of a label, a bar and a text; { hot } is red, { pale } is grey
const bars = (rows, top = Math.max(...rows.map((r) => (Number.isFinite(r.value) ? r.value : 0)), 1e-300)) => h('div.pg-bars', {}, rows.map((r) => [h('span.l' + (r.hot ? '.hot' : ''), {}, r.label), h('span.b', {}, h('i' + (r.hot ? '.hot' : r.pale ? '.pale' : ''), { style: `width:${Math.max(0, Math.min(100, 100 * r.value / top)) || 0}%` })), h('span.t' + (r.hot ? '.hot' : ''), {}, r.text ?? r.value)]));
// a matrix as cells: black positive, red negative; wrong(i, j) puts a frame around a cell
function matrix(data, M, N, { cell = 18, top, max = 16, wrong, digits, title } = {}) {
  const m = Math.min(M, max), n = Math.min(N, max * 2), t = top || Math.max(1e-9, ...Array.from(data, (v) => (Number.isFinite(v) ? Math.abs(v) : 0))); let s = '';
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) { const v = data[i * N + j], a = Number.isFinite(v) ? Math.min(1, Math.abs(v) / t) : 1, bad = wrong && wrong(i, j), x = j * cell, y = i * cell; s += `<g><title>(${i}, ${j}) = ${v}</title><rect x="${x + 0.5}" y="${y + 0.5}" width="${cell - 1}" height="${cell - 1}" fill="${v < 0 ? 'var(--accent)' : 'var(--ink)'}" fill-opacity="${(0.9 * a).toFixed(3)}" stroke="${bad ? 'var(--accent)' : 'var(--hair)'}" stroke-width="${bad ? 2.5 : 1}"/>${digits != null ? `<text x="${x + cell / 2}" y="${y + cell / 2 + 3.5}" text-anchor="middle" font-size="${Math.min(10, cell / 3)}" ${a > 0.5 ? 'class="inv"' : ''}>${Number.isFinite(v) ? +v.toFixed(digits) : v}</text>` : ''}</g>`; }
  const d = svg(n * cell, m * cell, s, 'mat'); if (title) d.prepend(h('div.pg-cap', {}, title)); if (M > m || N > n) d.append(h('div.pg-cap', {}, `the first ${m} × ${n} of ${M} × ${N}`)); return d;
}
const debounce = (fn, ms = 250) => { let t; const f = () => { clearTimeout(t); t = setTimeout(fn, ms); }; f.now = () => { clearTimeout(t); fn(); }; f.stop = () => clearTimeout(t); return f; };
const us = (ns) => (!Number.isFinite(ns) ? '–' : ns < 1000 ? `${ns.toFixed(0)} ns` : ns < 1e6 ? `${(ns / 1000).toFixed(ns < 1e4 ? 2 : 1)} µs` : `${(ns / 1e6).toFixed(2)} ms`);
const line = (e, id) => { const m = String(e?.stack || '').match(new RegExp(`${id}\\.js:(\\d+)`)); return m ? +m[1] - 2 : null; };
// an artifact's page saves through its runtime, which may arrive late or not at all; a page on disk saves through a link
let saver = null; (function look(tries) { if (window.claude?.use) window.claude.use('downloads').then((d) => { saver = d; }, () => {}); else if (tries) setTimeout(look, 250, tries - 1); })(12);
async function download(filename, bytes) {
  const data = new Blob([bytes]); if (saver) { try { await saver.save({ filename, data }); return 'Saved'; } catch (e) { return e?.code === 'declined' ? 'Not saved' : 'Could not save'; } } if (window.claude) return 'Saving is not available here';
  const a = h('a', { href: URL.createObjectURL(data), download: filename }); document.body.append(a); a.click(); a.remove(); return 'Saved';
}
/* ---------- the page ---------- */
const mem = {}, keep = { get(k) { try { return JSON.parse(localStorage.getItem('minirt-play:' + k)) ?? mem[k]; } catch (e) { return mem[k]; } }, set(k, v) { mem[k] = v; try { localStorage.setItem('minirt-play:' + k, JSON.stringify(v)); } catch (e) { /* kept for this visit only */ } } };
const page = h('div', { id: 'pg', hidden: true }); document.body.append(page);
let leave = null, back = null, open = null;
const order = Object.keys(BOOK.plays);
function show(id, params) {
  if (leave) { try { leave(); } catch (e) { /* it is going away */ } leave = null; }
  const p = BOOK.plays['play/' + id]; if (!p) { location.hash = 'chL'; return; } open = id;
  const mod = loader()('book:play/' + id), meta = mod.meta, body = h('div.pg-body'), alive = { on: true };
  const goals = meta.goals || [], done = new Set(keep.get(id + ':goals') || []), list = h('ol.pg-goals', {}, goals.map((g, i) => h('li' + (done.has(i) ? '.done' : ''), { title: 'Click to tick it off yourself', onclick: (e) => { done.has(i) ? done.delete(i) : done.add(i); keep.set(id + ':goals', [...done]); e.currentTarget.classList.toggle('done', done.has(i)); } }, g)));
  const api = { h, put, add, svg, text, esc, editor, select, slider, check, button, panel, table, bars, matrix, debounce, us, line, download, region, sandbox, guard, ticker, require: book, libs: BOOK.libs, alive,
    save: (k, v) => keep.set(id + ':' + k, v), load: (k) => keep.get(id + ':' + k), goal: (i) => { if (done.has(i)) return; done.add(i); keep.set(id + ':goals', [...done]); list.children[i].classList.add('done'); }, go: (to, q = {}) => { location.hash = 'play-' + to + Object.entries(q).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join(''); } };
  page.replaceChildren(h('div.pg-head', {}, h('button.btn.sm', { type: 'button', onclick: () => { location.hash = back || 'chL'; } }, '‹ Back to the book'), select('', order.map((k) => [k.slice(5), BOOK.plays[k].title]), id, (v) => { location.hash = 'play-' + v; }), h('button.btn.sm', { type: 'button', title: 'Forget what I changed here', onclick: () => { try { Object.keys(localStorage).filter((k) => k.startsWith('minirt-play:' + id + ':')).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* nothing was kept */ } Object.keys(mem).filter((k) => k.startsWith(id + ':')).forEach((k) => delete mem[k]); show(id, {}); } }, 'Start over')),
    h('div.pg-intro', {}, h('div', {}, h('h1', {}, meta.title), h('p', {}, meta.about)), goals.length ? h('details', { open: goals.length > done.size }, h('summary', {}, 'Things to try'), list) : null), body);
  page.hidden = false; document.body.classList.add('playing'); page.scrollTop = 0; document.title = `${meta.title} · ${BOOK.title}`;
  try { const stop = mod.mount(body, api, params); leave = () => { alive.on = false; if (typeof stop === 'function') stop(); }; } catch (e) { body.append(h('p.bad', {}, `This playground could not start: ${e.message}`)); console.error(e); }
}
function route(e) {
  const m = decodeURIComponent(location.hash.slice(1)).match(/^play-([\w-]+)((?:&.*)?)$/s);
  if (!m) { if (open) { if (leave) leave(); leave = open = null; page.replaceChildren(); page.hidden = true; document.body.classList.remove('playing'); const doc = document.getElementById('doc'), y = doc.dataset.y; if (y && location.hash === back) setTimeout(() => { doc.scrollTop = +y; }, 0); } return; }
  if (!open) { const doc = document.getElementById('doc'); doc.dataset.y = doc.scrollTop; back = e && e.oldURL && e.oldURL.includes('#') ? '#' + e.oldURL.split('#')[1] : '#chL'; }
  show(m[1], Object.fromEntries(m[2].slice(1).split('&').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i), kv.slice(i + 1)]; })));
}
addEventListener('hashchange', route);
/* ---------- the list of everything: small pictures are drawn when they come into view ---------- */
const queue = []; let busy = false;
const next = () => { const cv = queue.shift(); if (!cv) { busy = false; return; } busy = true; try { const m = loader()('book:' + cv.dataset.thumb), [W, H] = m.meta.size, params = Object.fromEntries(Object.entries(m.meta.params || {}).map(([k, v]) => [k, v?.value ?? v])), k = Math.min(2, devicePixelRatio || 1) * cv.clientWidth / W; if (params.step != null) params.step = cv.dataset.step ? +cv.dataset.step : -1; cv.width = W * k; cv.height = H * k; const ctx = cv.getContext('2d'); ctx.scale(k, k); const mouse = { x: -1e4, y: -1e4, down: false }; m.draw(ctx, { w: W, h: H, t: 4, frame: 0, dt: 0, params, state: m.setup ? m.setup({ w: W, h: H, params }) : undefined, mouse, tl: {} }); } catch (e) { console.error(cv.dataset.thumb, e); } setTimeout(next, 30); };
const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); queue.push(e.target); if (!busy) next(); } }, { rootMargin: '200px' });
new MutationObserver(() => document.querySelectorAll('canvas[data-thumb]:not([data-seen])').forEach((c) => { c.dataset.seen = '1'; seen.observe(c); })).observe(document.getElementById('doc'), { childList: true });
document.querySelectorAll('canvas[data-thumb]').forEach((c) => { c.dataset.seen = '1'; seen.observe(c); });
window.minirtPlay = { loader, sandbox, region };
route();
}
