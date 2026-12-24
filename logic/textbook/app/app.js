// app.js: the reader. Routing, contents, interactive figures, self-checks, the playground pane and the source editor.
(() => {
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f); else if (k === 'html') n.innerHTML = v; else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v); n.append(...kids.flat().filter((x) => x != null)); return n; };
const esc = Viz.esc, mini = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const data = JSON.parse($('#data').textContent), main = $('#main'), work = $('#work'), bench = $('#bench'), view = $('#view');
const store = { get(k) { try { return JSON.parse(localStorage.getItem('ble:' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('ble:' + k, JSON.stringify(v)); } catch { /* private window */ } } };
const wide = () => matchMedia('(min-width: 1181px)').matches;
const toast = (t) => { $('.toast')?.remove(); const n = el('div', { class: 'toast', role: 'status' }, t); document.body.append(n); setTimeout(() => n.remove(), 2200); };

/* ---------------------------------------------------------------- interactive figures */
const live = new Map();
function setPct(r) { r.style.setProperty('--pct', `${(r.value - r.min) / (r.max - r.min || 1) * 100}%`); }
function paramRow(key, q, value, id, change) {
  const lab = q.label || key, wid = `${id}-${key}`;
  if (q.options) return el('div', { class: 'prow sel' }, el('label', { for: wid }, lab), el('select', { id: wid, on: { change: (e) => change(e.target.value) } }, q.options.map((o) => el('option', { value: o, selected: String(o) === String(value) }, String(o)))));
  if (typeof q.value === 'boolean') return el('div', { class: 'prow' }, el('label', { for: wid }, lab), (() => { const c = el('input', { id: wid, type: 'checkbox', on: { change: (e) => change(e.target.checked) } }); c.checked = value; return c; })());
  if (q.text) return el('div', { class: 'prow' }, el('label', { for: wid }, lab), el('input', { id: wid, type: 'text', class: 'field', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', value, on: { input: (e) => change(e.target.value) } }));
  const out = el('output', {}, String(value)), r = el('input', { id: wid, type: 'range', min: q.min, max: q.max, step: q.step || 1, value, on: { input: (e) => { out.textContent = e.target.value; setPct(e.target); change(+e.target.value); } } }); setPct(r);
  return el('div', { class: 'prow' }, el('label', { for: wid }, lab), out, r);
}
class Interactive {
  constructor(fig) {
    this.fig = fig; this.id = fig.dataset.sketch; this.over = JSON.parse(fig.dataset.over || '{}'); this.uid = fig.id;
    fig.tabIndex = 0; this.stage = $('.ix-stage', fig); this.saying = $('.ix-say', fig); this.saying.setAttribute('aria-live', 'polite'); this.ctl = el('div', { class: 'ix-ctl' });
    this.tl = el('div', { class: 'tl', hidden: true }); this.saying.after(this.tl, this.ctl);
    $('.ix-h', fig).append(el('button', { class: 'btn sm', on: { click: () => openSource(this) } }, 'Source'), el('button', { class: 'btn sm', on: { click: () => this.reset() } }, 'Reset'));
    this.stage.addEventListener('click', (e) => { const a = e.target.closest('[data-act]'); if (a) this.act(a.dataset.act); });
    this.stage.addEventListener('keydown', (e) => { const a = e.target.closest('[data-act]'); if (a && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.act(a.dataset.act, true); } });
    fig.addEventListener('keydown', (e) => { if (!this.n || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return; const to = { ArrowRight: this.k + 1, ArrowLeft: this.k - 1, Home: 0, End: this.n }[e.key]; if (to !== undefined) { e.preventDefault(); this.stop(); this.go(to); } });
    this.reset();
  }
  get def() { return Book.sketches[this.id]; }
  reset(over = this.over, k) { this.stop(); this.p = Book.defaults(this.def, over); this.k = k ?? over.k ?? this.def.k0 ?? 0; this.model(); this.controls(); this.draw(); }
  model() { const d = this.def; this.m = d.setup ? d.setup(this.p) : {}; this.s = d.init ? d.init(this.m, this.p) : {}; }
  set(p, keep) { Object.assign(this.p, p); if (keep) this.m = this.def.setup ? this.def.setup(this.p) : {}; else this.model(); if (this.def.k0 !== undefined && !keep) this.k = this.def.k0; this.controls(); }
  controls() {
    const d = this.def; this.ctl.replaceChildren(...(d.actions ? [el('div', { class: 'acts' }, d.actions.map((a) => el('button', { class: 'btn sm', on: { click: () => this.act(a.act) } }, a.label)))] : []),
      ...Object.entries(d.params || {}).map(([k, q]) => paramRow(k, q, this.p[k], this.uid, (v) => { this.p[k] = v; try { this.model(); this.fault = null; } catch (e) { this.fault = e; } if (d.k0 !== undefined) this.k = d.k0; this.draw(); })));
    this.ctl.hidden = !this.ctl.children.length;
  }
  draw() {
    const d = this.def, foc = document.activeElement?.dataset?.act; let svg, say;
    try {
      if (this.fault) throw this.fault;
      this.n = d.steps ? d.steps(this.m, this.p, this.s) : 0; this.k = Math.max(0, Math.min(this.n, this.k === 'last' ? this.n : +this.k));
      const env = { p: this.p, m: this.m, s: this.s, k: this.k, n: this.n }; svg = d.draw(env); say = d.say ? d.say(env) : '';
    } catch (e) { this.saying.innerHTML = `<span class="bad">${esc(e.message)}</span>`; return; }
    this.stage.innerHTML = svg.replace(/id="(\w+)"/g, `id="${this.uid}-$1"`).replace(/url\(#(\w+)\)/g, `url(#${this.uid}-$1)`).replace('<svg ', `<svg class="figsvg" role="group" aria-label="${esc(d.title)}" `);
    for (const n of $$('rect[data-act], circle[data-act]', this.stage)) { n.setAttribute('tabindex', '0'); n.setAttribute('role', 'button'); n.setAttribute('aria-label', n.dataset.name || n.dataset.act); }
    if (foc && this.refocus) this.stage.querySelector(`[data-act="${CSS.escape(foc)}"][tabindex]`)?.focus();
    this.refocus = false; this.saying.innerHTML = mini(say); this.saying.hidden = !d.say; this.timeline();
  }
  timeline() {
    this.tl.hidden = !this.n; if (!this.n) return;
    if (!this.tl.children.length) {
      const b = (t, l, f) => el('button', { class: 'btn', 'aria-label': l, on: { click: () => { this.stop(); f(); } } }, t);
      this.playb = el('button', { class: 'btn', on: { click: () => this.timer ? this.stop() : this.play() } }, 'Play');
      this.r = el('input', { type: 'range', class: 'tl-r', min: 0, step: 1, 'aria-label': 'step', on: { input: (e) => { this.stop(); this.go(+e.target.value); } } }); this.kk = el('span', { class: 'tl-k' });
      this.tl.append(b('|◀', 'first step', () => this.go(0)), b('◀ Step', 'step back', () => this.go(this.k - 1)), b('Step ▶', 'step forward', () => this.go(this.k + 1)), b('▶|', 'last step', () => this.go(this.n)), this.playb, this.r, this.kk);
    }
    this.r.max = this.n; this.r.value = this.k; setPct(this.r); this.kk.textContent = `${this.k} / ${this.n}`;
  }
  go(k) { this.k = Math.max(0, Math.min(this.n, k)); this.draw(); }
  play() { if (this.k >= this.n) this.k = 0; this.playb.textContent = 'Pause'; this.draw(); this.timer = setInterval(() => { if (this.k >= this.n) this.stop(); else this.go(this.k + 1); }, 1000); }
  stop() { clearInterval(this.timer); this.timer = null; if (this.playb) this.playb.textContent = 'Play'; }
  act(a, key) { this.refocus = key; const env = { p: this.p, m: this.m, s: this.s, k: this.k, n: this.n, set: (p, keep) => this.set(p, keep), go: (k) => { this.k = k; } }; this.def.act?.(a, env); this.draw(); }
}
function wake(art) { if (art.dataset.awake) return; art.dataset.awake = '1'; $$('figure.ix', art).forEach((f) => { try { live.set(f.dataset.sketch, new Interactive(f)); } catch (e) { console.error(f.dataset.sketch, e); } }); }   // started when the chapter is first opened
const liveFig = (id) => { const f = $(`figure.ix[data-sketch="${id}"]`); if (f) wake(f.closest('article')); return live.get(id); };

/* ---------------------------------------------------------------- self-checks */
$$('.check').forEach((c) => $$('.opt', c).forEach((o) => o.addEventListener('click', () => { $$('.opt', c).forEach((x) => x.classList.remove('yes', 'no')); const ok = o.dataset.ok === '1'; o.classList.add(ok ? 'yes' : 'no'); $('.fb', c).innerHTML = `<b>${ok ? 'Yes.' : 'Not quite.'}</b> ${o.dataset.fb}`; })));

/* ---------------------------------------------------------------- an editor with highlighting and line numbers */
function editor(value, { hl = hlProlog, change, label = 'program' } = {}) {
  const gut = el('div', { class: 'gutter-in' }), pre = el('pre', { 'aria-hidden': 'true' }), ta = el('textarea', { spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', wrap: 'off', 'aria-label': label });
  const box = el('div', { class: 'ed' }, el('div', { class: 'gutter' }, gut), el('div', { class: 'code' }, pre, ta)); let bad = 0;
  const paint = () => { pre.innerHTML = hl(ta.value) + '\n'; const n = ta.value.split('\n').length; gut.innerHTML = Array.from({ length: n }, (_, i) => `<div${i + 1 === bad ? ' class="err"' : ''}>${i + 1}</div>`).join(''); };
  const sync = () => { pre.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`; gut.style.transform = `translateY(${-ta.scrollTop}px)`; };
  pre.style.overflow = 'visible'; pre.style.inset = '0 auto auto 0'; ta.value = value; ta.addEventListener('scroll', sync); ta.addEventListener('input', () => { paint(); change?.(ta.value); });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Tab' && !e.shiftKey && ta.dataset.tab) { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); } });
  paint(); return { box, ta, get value() { return ta.value; }, set value(v) { ta.value = v; ta.scrollTop = 0; paint(); sync(); }, error(line) { bad = line || 0; paint(); } };
}
const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
const seg = (items, on, pick) => { const s = el('span', { class: 'seg sm', role: 'group' }); const set = (v) => [...s.children].forEach((b) => { b.classList.toggle('on', b.dataset.v === v); b.setAttribute('aria-pressed', b.dataset.v === v); }); s.append(...items.map((i) => el('button', { 'data-v': i, on: { click: () => { set(i); pick(i); } } }, i))); set(on); s.set = set; return s; };
window.UI = { $, $$, el, esc, mini, editor, debounce, seg, store, toast, svg: (h) => el('div', { class: 'fig', html: h.replace('<svg ', '<svg class="figsvg" ') }) };

/* ---------------------------------------------------------------- the bench: playgrounds and source */
const pgs = Object.values(Book.playgrounds), made = {}; let tab = null;
const tabs = el('div', { class: 'ptabs' }), panes = el('div', { class: 'bpane' }); bench.append(tabs, panes);
function drawTabs() {                                            // one menu for all playgrounds, so that twenty of them fit on a phone
  const pick = el('select', { class: 'ppick', 'aria-label': 'Playground', on: { change: (e) => openPlay(e.target.value) } }, tab === 'source' ? el('option', { value: '', selected: true }, 'Playgrounds') : null, pgs.map((g) => el('option', { value: g.id, selected: tab === g.id }, `${g.ch} · ${g.title}`)));
  tabs.replaceChildren(pick, ...(made.source ? [el('button', { class: tab === 'source' ? 'on' : '', 'aria-pressed': String(tab === 'source'), on: { click: () => show('source') } }, 'Source')] : []), el('button', { class: 'x', 'aria-label': 'Close the playground', on: { click: () => setBench(false) } }, '✕'));
}
function show(id) { tab = id; for (const [k, v] of Object.entries(made)) v.node.hidden = k !== id; drawTabs(); panes.scrollTop = 0; }
function openPlay(id, over = {}) {
  const g = Book.playgrounds[id]; if (!g) return;
  if (!made[id]) { const node = el('div', { class: 'pg' }); panes.append(node); made[id] = { node, api: g.mount(node) }; }
  show(id); setBench(true); if (Object.keys(over).length) made[id].api.load(over); store.set('play', id);
}
function setBench(on) { work.classList.toggle('nobench', !on); $('#benchbtn').classList.toggle('on', on); if (wide()) store.set('bench', on); }
$('#benchbtn').addEventListener('click', () => { const closed = work.classList.contains('nobench'); if (closed && !tab) openPlay(playFor()); else setBench(closed); });
const playFor = () => { const n = current.ch || 1; return (pgs.find((g) => g.ch === n) || pgs[0]).id; };

async function openSource(ix) {
  const file = `sketches/${ix.id.split('/')[0]}.js`; let text;
  try { text = await (await fetch(file)).text(); } catch { toast('The source file could not be loaded.'); return; }
  const at = text.indexOf(`Book.sketch('${ix.id}'`), end = text.indexOf('\n});', at) + 4, orig = text.slice(at, end);
  if (!made.source) { const node = el('div', { class: 'pg' }); panes.append(node); made.source = { node }; }
  const foot = el('div', { class: 'msg' }, 'Edit the code and press Run. The figure in the text changes; nothing else does.');
  const ed = editor(store.get('src:' + ix.id) || orig, { hl: hlJs, label: 'sketch source' }); ed.box.style.height = 'min(60vh, 560px)';
  const run = () => { try { const shim = { sketch: (id, d) => { d.id = id; Book.sketches[id] = d; }, sketches: Book.sketches }; new Function('Book', 'L', 'V', text.slice(0, at) + ed.value + text.slice(end))(shim, L, V); ix.reset(); foot.className = 'msg'; foot.textContent = 'Running your version.'; store.set('src:' + ix.id, ed.value === orig ? null : ed.value); } catch (e) { foot.className = 'msg bad'; foot.textContent = e.message; } };
  made.source.node.replaceChildren(el('div', { class: 'row' }, el('b', { class: 'grow' }, ix.def.title), el('button', { class: 'btn sm primary', on: { click: run } }, 'Run'), el('button', { class: 'btn sm', on: { click: () => { ed.value = orig; run(); foot.textContent = 'Back to the original.'; } } }, 'Revert')), ed.box, foot,
    el('div', { class: 'res' }, el('p', {}, 'A sketch is a drawing function of its parameters, its model and a step number. It calls the same library as the text: ', el('code', {}, 'L'), ' is the engine (lib/logic.js) and ', el('code', {}, 'V'), ' the drawing helpers (lib/viz.js).')));
  show('source'); setBench(true);
}
const KW = /^(const|let|var|function|return|if|else|for|while|do|of|in|new|class|this|typeof|break|continue|switch|case|default|try|catch|throw)$/;
const hlJs = (s) => s.replace(/(\/\/[^\n]*)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)|(=>)|([A-Za-z_$][\w$]*)|([^])/g, (m, c, q, a, w) => c ? `<span class="tk-c">${esc(c)}</span>` : q ? `<span class="tk-s">${esc(q)}</span>` : a ? `<span class="tk-e">=&gt;</span>` : w && KW.test(w) ? `<span class="tk-k">${w}</span>` : esc(m));

/* ---------------------------------------------------------------- contents and routing */
const rail = $('#rail'), menu = $('#menu'), current = { ch: 1, sec: null, view: 'read' };
function contents(node) {
  node.replaceChildren(...Object.entries(data.parts).flatMap(([p, [num, title]]) => [el('div', { class: 'part' }, el('b', {}, num), title), ...data.plan.filter((c) => c.part === +p).flatMap((c) => {
    const have = data.chapters.find((x) => x.n === c.n); if (!have) return [el('div', { class: 'citem soon' }, el('span', { class: 'n' }, String(c.n)), el('span', {}, c.title), el('small', {}, 'Planned'))];
    return [el('button', { class: 'citem' + (current.view === 'read' && current.ch === c.n ? ' on' : ''), 'data-go': `#ch${c.n}` }, el('span', { class: 'n' }, String(c.n)), el('span', {}, have.title), el('small', {}, have.about)),
      ...(current.ch === c.n && current.view === 'read' ? have.secs.map((s) => el('a', { class: 'sec', href: '#' + s.id, 'data-sec': s.id, html: `${s.num} ${s.title}` })) : [])];
  })]), el('div', { class: 'part' }, 'Find'), el('button', { class: 'citem', 'data-go': '#search' }, el('span', { class: 'n' }, ''), el('span', {}, 'Search the text')), el('button', { class: 'citem', 'data-go': '#index' }, el('span', { class: 'n' }, ''), el('span', {}, 'Index of terms and code')));
}
function flash(n) { n.classList.remove('flash'); void n.offsetWidth; n.classList.add('flash'); }
function scrollTo(n, off = 14) { const f = $('#findbar'); main.scrollTop += n.getBoundingClientRect().top - main.getBoundingClientRect().top - off - (f ? f.offsetHeight : 0); }
function openChapter(ch, target, opts = {}) {
  const art = $(`#ch${ch}`); if (!art) return false;
  const same = current.view === 'read' && current.ch === ch && !art.hidden; current.view = 'read'; current.ch = ch; view.hidden = true; $$('article.doc').forEach((a) => { a.hidden = a !== art; }); wake(art);
  if (!same || !openChapter.once) { openChapter.once = true; contents(rail); $('#chapbtn .ptitle').textContent = `${ch} · ${data.chapters.find((c) => c.n === ch).title}`; }
  BookSearch.afterSection(art, same);
  if (target) { scrollTo(target); if (opts.flash) flash(target); } else if (!same || !opts.stay) main.scrollTop = 0;
  spy(); store.set('at', ch); return true;
}
function openView(name) { current.view = name; $$('article.doc').forEach((a) => { a.hidden = true; }); view.hidden = false; $('#chapbtn .ptitle').textContent = name === 'search' ? 'Search' : 'Index'; contents(rail); main.scrollTop = 0; name === 'search' ? BookSearch.page(view) : BookSearch.indexPage(view); }
function route() {
  const h = location.hash.slice(1); menu.hidden = true;
  if (h === 'search' || h === 'index') return openView(h);
  const m = h.match(/^ch(\d+)$/); if (m) return openChapter(+m[1]);
  const t = h ? document.getElementById(h) : null, art = t?.closest('article.doc'); if (t && art) return openChapter(+art.dataset.ch, t, { flash: !/^s-/.test(h) });
  openChapter(store.get('at') && $(`#ch${store.get('at')}`) ? store.get('at') : 1);
}
function go(h) { if (location.hash === h) route(); else location.hash = h; }
function spy() {
  if (current.view !== 'read') return; const top = main.getBoundingClientRect().top + 90; let on = null;
  for (const h of $$(`#ch${current.ch} h2[id]`)) { if (h.getBoundingClientRect().top <= top) on = h.id; else break; }
  if (on !== current.sec) { current.sec = on; $$('#rail .sec').forEach((a) => a.classList.toggle('on', a.dataset.sec === on)); }
}
main.addEventListener('scroll', () => { if (!spy.q) { spy.q = requestAnimationFrame(() => { spy.q = 0; spy(); }); } }, { passive: true });
window.Reader = { go, openChapter, scrollTo, flash, current, data, main, store };

document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]'); if (g) { go(g.dataset.go); return; }
  const p = e.target.closest('[data-play]'); if (p) { e.preventDefault(); openPlay(p.dataset.play, JSON.parse(p.dataset.over || '{}')); return; }
  const s = e.target.closest('a[data-sketch]'); if (s) { e.preventDefault(); const ix = liveFig(s.dataset.sketch); if (ix) { const o = JSON.parse(s.dataset.over || '{}'); const { k, ...params } = o; openChapter(+ix.fig.closest('article').dataset.ch, ix.fig, { stay: true }); ix.reset({ ...ix.over, ...params }, k === undefined ? undefined : k === 'last' ? 'last' : +k); flash(ix.fig); } return; }
  const a = e.target.closest('a[href^="#"]'); if (a) { e.preventDefault(); go(a.getAttribute('href')); return; }
  if (!e.target.closest('#menu, #chapbtn')) menu.hidden = true;
});
$('#chapbtn').addEventListener('click', () => { if (menu.hidden) { contents(menu); menu.hidden = false; } else menu.hidden = true; });
document.addEventListener('keydown', (e) => { const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName); if (e.key === '/' && !typing) { e.preventDefault(); go('#search'); } if (e.key === 'Escape') { if (!menu.hidden) menu.hidden = true; else if (!typing) BookSearch.close(); } if ((e.metaKey || e.ctrlKey) && e.key === 'g' && BookSearch.active()) { e.preventDefault(); BookSearch.step(e.shiftKey ? -1 : 1); } });
addEventListener('hashchange', route);
{ let last = innerWidth, was = wide(); new ResizeObserver(() => { if (innerWidth === last) return; last = innerWidth; const now = wide(); if (was && !now) setBench(false); /* a side pane must not become a sheet over the text */ else if (!was && now && store.get('bench') !== false && work.classList.contains('nobench')) openPlay(tab && tab !== 'source' ? tab : playFor()); was = now; const h = current.sec && document.getElementById(current.sec); if (h && current.view === 'read') { /* keep the reader's place when the text reflows */ const f = main.scrollTop / Math.max(1, main.scrollHeight); requestAnimationFrame(() => { main.scrollTop = f * main.scrollHeight; }); } }).observe(document.body); }

/* ---------------------------------------------------------------- PDF */
{ const a = $('#pdf'); if (data.pdf) { a.href = data.pdf; a.hidden = false; let dl = null; try { window.claude?.use?.('downloads')?.then((d) => { dl = d; }, () => {}); } catch { /* the link opens the file */ }
  a.addEventListener('click', async (e) => { if (!dl) return; e.preventDefault(); if (a.dataset.busy) return; a.dataset.busy = '1'; a.textContent = 'Preparing…'; try { const r = await fetch(a.href); if (!r.ok) throw new Error('fetch'); await dl.save({ filename: a.dataset.filename, data: await r.blob() }); } catch (x) { if (x.message === 'fetch') toast('The PDF could not be loaded.'); } a.textContent = 'PDF'; delete a.dataset.busy; }); } }

/* ---------------------------------------------------------------- start; a new version of the page keeps the place and the open playground */
let started = false;
const safely = (f) => { try { return f(); } catch (e) { console.error(e); } };               // one failing step must not stop the others
const start = (kept) => {
  if (started) return; started = true; kept = kept || {};
  safely(() => contents(rail)); safely(route);
  if (current.view === 'read' && !openChapter.once) safely(() => openChapter(1));
  safely(() => { if (wide() && store.get('bench') !== false) openPlay(kept.tab && Book.playgrounds[kept.tab] ? kept.tab : playFor()); else setBench(false); });
  if (kept.top) requestAnimationFrame(() => { main.scrollTop = kept.top; });
  safely(() => BookSearch.warm());
};
safely(() => window.claude?.hot?.snapshot?.(() => ({ top: main.scrollTop, tab: tab === 'source' ? null : tab })));
if (window.claude?.hot?.ready) { safely(() => window.claude.hot.ready(start)); setTimeout(start, 800); } else start(safely(() => window.claude?.hot?.data));
})();
