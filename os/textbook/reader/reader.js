// reader.js — the book's reader: contents, chapter, bench. Chapters arrive pre-rendered in the book data; this file
// adds routing, the lab: links, the bench that runs sketches, walkthroughs and the reference cards.
{
const BOOK = JSON.parse(document.getElementById('book').textContent);
const MD = window.KilnMD;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = MD.esc;
const store = { get(k) { try { return localStorage.getItem((BOOK.id || 'os') + ':' + k); } catch (e) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem((BOOK.id || 'os') + ':' + k) : localStorage.setItem((BOOK.id || 'os') + ':' + k, v); } catch (e) {} } };
const chapterBy = (n) => BOOK.chapters.find((c) => String(c.n) === String(n));
const label = (c) => c.label || (c.n === 0 ? 'Preface' : /^[A-Z]$/.test(String(c.n)) ? `Appendix ${c.n}` : `Chapter ${c.n}`);

/* ---------- the book's modules: sketches and lib/ may require('book:…') ---------- */
const cache = new Map();
function bookRequire(name) {
  if (!name.startsWith('book:')) throw new Error(`Sketches are self-contained: require('${name}') is not available; use the book's own modules (book:lib/…).`);
  const id = name.slice(5);
  if (id === 'lib/ctk') { if (!window.CTK) throw new Error('The compiler toolkit bundle did not load.'); return window.CTK; }
  if (cache.has(id)) return cache.get(id).exports;
  const src = BOOK.libs[id] ?? (BOOK.sketches[id] && BOOK.sketches[id].src);
  if (src == null) throw new Error(`book: no module ${id}`);
  const module = { exports: {} }; cache.set(id, module);
  new Function('module', 'exports', 'require', src + `\n//# sourceURL=book/${id}.js`)(module, module.exports, bookRequire);
  return module.exports;
}
function compile(src) {
  const module = { exports: {} };
  new Function('module', 'exports', 'require', src + '\n//# sourceURL=sketch.js')(module, module.exports, bookRequire);
  return module.exports;
}
const errLine = (e) => { const m = String(e && e.stack || '').match(/sketch\.js:(\d+):\d+/); return m ? +m[1] - 2 : null; };
const fmt = (x) => Math.abs(x) >= 100 || Number.isInteger(x) ? String(Math.round(x * 100) / 100) : x.toFixed(Math.abs(x) < 0.01 ? 4 : Math.abs(x) < 1 ? 3 : 2);
const paintRange = (inp) => { const lo = +inp.min || 0, hi = +inp.max || 1; inp.style.setProperty('--pct', `${(100 * ((+inp.value - lo) / ((hi - lo) || 1))).toFixed(2)}%`); };

/* ---------- the bench: one sketch at a time, as in the handbook ---------- */
class Bench {
  constructor(el) {
    this.el = el; this.id = null; this.visible = true;
    el.innerHTML = `
      <div class="bhead"><div class="row"><select class="field" aria-label="Sketch"></select><span class="chip"></span></div><p class="about"></p></div>
      <div class="stage"><canvas width="480" height="320" tabindex="0" aria-label="sketch canvas; ← and → step a sketch that plays a sequence"></canvas></div>
      <div class="tl" hidden><button class="btn sm" data-a="first" title="First step (Home)" aria-label="first step">|◀</button><button class="btn sm" data-a="back" title="Step back (←)">◀ Step</button><button class="btn sm" data-a="fwd" title="Step forward (→)">Step ▶</button><button class="btn sm" data-a="last" title="Last step (End)" aria-label="last step">▶|</button><input type="range" class="tl-r" min="0" max="1" step="1" value="0" aria-label="timeline"><span class="tl-k"></span></div>
      <div class="btools"><button class="btn sm" data-a="play">Pause</button><button class="btn sm" data-a="restart">Restart</button><button class="btn sm" data-a="src">Edit source</button><span class="stat"></span></div>
      <div class="params"></div>
      <div class="srcwrap" hidden>
        <div class="btools"><button class="btn sm primary" data-a="run" title="Run the edited source (Ctrl/Cmd + Enter)">Run</button><button class="btn sm" data-a="revert" disabled>Revert</button><span class="stat">Ctrl/Cmd + Enter runs your edits · edits stay in this browser</span></div>
        <div class="ed"><div class="gutter"><div class="gutter-in"></div></div><div class="code"><pre aria-hidden="true"></pre><textarea spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Sketch source"></textarea></div></div>
        <div class="efoot"></div>
      </div>`;
    this.cv = $('canvas', el); this.ctx = this.cv.getContext('2d');
    this.ta = $('textarea', el); this.hl = $('.code pre', el); this.gut = $('.gutter-in', el);
    this.playing = true; this.t = 0; this.frame = 0; this.last = 0; this.nextAt = 0; this.mouse = { x: 0, y: 0, down: false };
    $('select', el).addEventListener('change', (e) => this.open(e.target.value));
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) this.action(b.dataset.a, b); });
    this.ta.addEventListener('input', () => { this.paint(null); $('[data-a=revert]', el).disabled = false; });
    this.ta.addEventListener('scroll', () => this.sync());
    this.ta.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); this.runEdited(); }
      else if (e.key === 'Tab') { e.preventDefault(); const a = this.ta.selectionStart; this.ta.setRangeText('  ', a, this.ta.selectionEnd, 'end'); this.paint(null); }
    });
    const pt = (e) => { const r = this.cv.getBoundingClientRect(); this.mouse.x = (e.clientX - r.left) / r.width * this.W; this.mouse.y = (e.clientY - r.top) / r.height * this.H; };
    this.cv.addEventListener('pointermove', (e) => { pt(e); this.pointer('move'); if (!this.playing || this.meta?.still) this.draw(); });
    this.cv.addEventListener('pointerdown', (e) => { pt(e); this.mouse.down = true; this.cv.setPointerCapture(e.pointerId); this.pointer('down'); if (!this.playing || this.meta?.still) this.draw(); });
    this.cv.addEventListener('pointerup', () => { this.mouse.down = false; this.pointer('up'); if (this.meta?.still) this.draw(); });
    this.cv.addEventListener('pointerleave', () => { this.mouse.x = this.mouse.y = -1e4; if (this.meta?.still) this.draw(); });
    this.tl = {}; this.tlr = $('.tl-r', el);
    this.tlr.addEventListener('input', () => this.stepTo(+this.tlr.value));
    el.addEventListener('keydown', (e) => {
      if (e.target.closest('textarea, input, select') || this.tl.n == null) return;
      const k = this.tl.k ?? 0, go = { ArrowRight: k + 1, ArrowLeft: k - 1, Home: 0, End: this.tl.n }[e.key];
      if (go != null) { e.preventDefault(); this.stepTo(go); }
    });
    new ResizeObserver(() => this.fit()).observe($('.stage', el));
  }
  choices(ids) {
    const sel = $('select', this.el);
    sel.innerHTML = ids.map((id) => `<option value="${esc(id)}">${esc(BOOK.sketches[id].title)}</option>`).join('');
    if (this.id && ids.includes(this.id)) sel.value = this.id;
  }
  // a sketch may export pointer(env, 'down' | 'move' | 'up'): it changes env.state or env.params, and returns true when a
  // parameter changed, so that the controls are redrawn
  pointer(type) {
    const m = this.mod; if (!m || !m.pointer || this.err) return;
    try { if (m.pointer({ w: this.W, h: this.H, t: this.t, params: this.params, state: this.state, mouse: this.mouse }, type)) this.buildParams(); } catch (e) { this.setErr(e); }
  }
  stepTo(k) {
    if (this.tl.n == null || !this.meta.params || !('step' in this.meta.params)) return;
    this.params.step = Math.max(0, Math.min(this.tl.n, Math.round(k))); this.syncStepSlider();
    this.playing = false; $('[data-a=play]', this.el).textContent = 'Play';
    this.draw();
  }
  resume() {
    if (this.params && this.params.step >= 0 && this.tl.n != null) { this.t = this.params.step / (this.tl.rate || 6); this.params.step = -1; this.syncStepSlider(); }
    this.playing = true; $('[data-a=play]', this.el).textContent = 'Pause';
  }
  syncStepSlider() {
    const inp = $('input[data-k=step]', this.el); if (!inp) return;
    inp.value = this.params.step; paintRange(inp);
    const out = inp.parentElement.querySelector('output'); if (out) out.textContent = fmt(this.params.step);
  }
  srcOf(id) { return store.get('src:' + id) || BOOK.sketches[id].src; }
  open(id, overrides) {
    if (!BOOK.sketches[id]) return;
    const sel = $('select', this.el);
    if (![...sel.options].some((o) => o.value === id)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(id)}">${esc(BOOK.sketches[id].title)}</option>`);
    sel.value = id; this.id = id;
    $('.bhead .chip', this.el).textContent = id;
    this.ta.value = this.srcOf(id); $('[data-a=revert]', this.el).disabled = !store.get('src:' + id);
    this.sync(); this.load(this.ta.value, false, overrides);
  }
  action(a, b) {
    if (a === 'play') { if (this.playing) { this.playing = false; b.textContent = 'Play'; this.draw(); } else this.resume(); }
    else if (a === 'restart') { this.t = 0; this.frame = 0; if (this.params && this.params.step >= 0) { this.params.step = -1; this.syncStepSlider(); } this.setup(); this.nextAt = 0; this.resume(); this.draw(); }
    else if (a === 'first' || a === 'back' || a === 'fwd' || a === 'last') { const k = this.tl.k ?? 0; this.stepTo({ first: 0, back: k - 1, fwd: k + 1, last: this.tl.n }[a]); }
    else if (a === 'src') { const w = $('.srcwrap', this.el); w.hidden = !w.hidden; b.classList.toggle('on', !w.hidden); this.paint(null); }
    else if (a === 'run') this.runEdited();
    else if (a === 'revert') { store.set('src:' + this.id, null); this.ta.value = BOOK.sketches[this.id].src; b.disabled = true; this.load(this.ta.value, false); }
  }
  runEdited() {
    const src = this.ta.value, orig = BOOK.sketches[this.id].src;
    store.set('src:' + this.id, src === orig ? null : src);
    $('[data-a=revert]', this.el).disabled = src === orig;
    this.load(src, true);
  }
  setErr(e) {
    this.err = e;
    const ln = e ? errLine(e) : null;
    $('.efoot', this.el).innerHTML = e ? `<span class="bad">${esc(e.message || String(e))}${ln ? ` (line ${ln})` : ''}</span>` : '';
    if (e) { $('.btools .stat', this.el).innerHTML = '<span class="bad">stopped on an error</span>'; if ($('.srcwrap', this.el).hidden) $('.bhead .about', this.el).innerHTML = `<span class="bad">${esc(e.message || String(e))}</span>`; }
    this.paint(ln);
  }
  paint(errLn) {
    if ($('.srcwrap', this.el).hidden) return;
    const lines = MD.highlightLines(this.ta.value);
    this.hl.innerHTML = lines.map((l, i) => errLn === i + 1 ? `<span class="err-line">${l || ' '}</span>` : l).join('\n') + '\n';
    this.gut.innerHTML = lines.map((_, i) => `<div${errLn === i + 1 ? ' class="err"' : ''}>${i + 1}</div>`).join('');
    this.sync();
  }
  sync() { this.hl.style.transform = `translate(${-this.ta.scrollLeft}px, ${-this.ta.scrollTop}px)`; this.gut.style.transform = `translateY(${-this.ta.scrollTop}px)`; }
  load(src, keep, overrides) {
    let mod;
    try { mod = compile(src); } catch (e) { this.setErr(e); return false; }
    this.mod = mod; this.meta = mod.meta || {};
    const [W, H] = this.meta.size || [480, 320];
    this.W = W; this.H = H; this.cv.style.touchAction = this.meta.touch || (mod.pointer ? 'manipulation' : '');
    const prev = this.params || {};
    this.params = {};
    for (const [k, v] of Object.entries(this.meta.params || {})) this.params[k] = v && typeof v === 'object' && 'value' in v ? v.value : v;
    if (keep) for (const k of Object.keys(this.params)) if (k in prev) this.params[k] = prev[k];
    if (overrides) for (const [k, v] of Object.entries(overrides)) if (k in this.params) this.params[k] = typeof this.params[k] === 'number' ? +v : typeof this.params[k] === 'boolean' ? v === 'true' || v === '1' : v;
    this.fit();
    $('.bhead .about', this.el).textContent = this.meta.about || BOOK.sketches[this.id].about || '';
    this.buildParams(); this.err = null; this.setErr(null); this.setup();
    this.t = 0; this.frame = 0; this.slow = false; this.nextAt = 0; this.mouse = { x: -1e4, y: -1e4, down: false };
    if (this.params.step >= 0) { this.playing = false; $('[data-a=play]', this.el).textContent = 'Play'; } else this.resume();
    this.draw();
    return true;
  }
  fit() {
    if (!this.W) return;
    const stage = $('.stage', this.el), avail = Math.max(120, stage.clientWidth - 30);
    const css = Math.min(this.W, avail), dpr = Math.min(2, window.devicePixelRatio || 1);
    this.dpr = dpr * css / this.W;
    this.cv.width = Math.round(this.W * this.dpr); this.cv.height = Math.round(this.H * this.dpr);
    this.cv.style.width = css + 'px'; this.cv.style.height = (css * this.H / this.W) + 'px';
    if (this.mod) this.draw();
  }
  setup() { try { this.state = this.mod && this.mod.setup ? this.mod.setup({ w: this.W, h: this.H, params: this.params }) : undefined; } catch (e) { this.setErr(e); } }
  buildParams() {
    const box = $('.params', this.el), ps = this.meta.params || {};
    box.innerHTML = '';
    for (const [k, spec] of Object.entries(ps)) {
      const v = this.params[k], row = document.createElement('div'); row.className = 'prow';
      const id = 'p-' + this.id.replace(/\W/g, '-') + '-' + k;
      const lab = esc((spec && spec.label) || k);
      if (spec && Array.isArray(spec.options)) {
        row.innerHTML = `<label for="${id}">${lab}</label><select id="${id}">${spec.options.map((o) => `<option${String(o) === String(v) ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
        row.querySelector('select').onchange = (e) => this.set(k, typeof spec.value === 'number' ? +e.target.value : e.target.value);
      } else if (typeof v === 'boolean') {
        row.innerHTML = `<label for="${id}">${lab}</label><input id="${id}" type="checkbox"${v ? ' checked' : ''}>`;
        row.querySelector('input').onchange = (e) => this.set(k, e.target.checked);
      } else if (typeof v === 'number') {
        const min = spec.min ?? 0, max = spec.max ?? Math.max(1, v * 2), step = spec.step ?? (max - min) / 100;
        row.innerHTML = `<label for="${id}">${lab}</label><output>${fmt(v)}</output><input id="${id}" data-k="${esc(k)}" type="range" min="${min}" max="${max}" step="${step}" value="${v}">`;
        const out = row.querySelector('output'), inp = row.querySelector('input'); paintRange(inp);
        inp.oninput = (e) => { out.textContent = fmt(+e.target.value); paintRange(inp); this.set(k, +e.target.value); };
      } else continue;
      box.appendChild(row);
    }
  }
  set(k, v) {
    this.params[k] = v;
    if (k === 'step') { if (v >= 0) { this.playing = false; $('[data-a=play]', this.el).textContent = 'Play'; } else this.resume(); }
    else if (k !== 'rate') this.setup();
    this.nextAt = 0; if (!this.playing) this.draw();
  }
  draw() {
    const m = this.mod; if (!m || this.err) return;
    this.tl = {};
    const env = { w: this.W, h: this.H, t: this.t, frame: this.frame, dt: 1 / 60, params: this.params, state: this.state, mouse: this.mouse, tl: this.tl };
    const t0 = performance.now();
    try { this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); this.ctx.save(); m.draw(this.ctx, env); this.ctx.restore(); }
    catch (e) { this.setErr(e); return; }
    const ms = performance.now() - t0;
    this.slow = ms > 40;
    $('.btools .stat', this.el).innerHTML = `t ${this.t.toFixed(1)} s · ${ms.toFixed(ms < 10 ? 1 : 0)} ms/frame${this.slow ? ' · redrawn 4×/s' : ''}`;
    const bar = $('.tl', this.el), has = this.tl.n != null && this.meta.params && 'step' in this.meta.params;
    bar.hidden = !has;
    if (has) {
      const n = this.tl.n, k = this.tl.k;
      if (+this.tlr.max !== n) this.tlr.max = n;
      if (document.activeElement !== this.tlr || !this.playing) this.tlr.value = k;
      paintRange(this.tlr);
      $('.tl-k', this.el).textContent = `${k} / ${n}`;
      $('[data-a=first]', this.el).disabled = $('[data-a=back]', this.el).disabled = k <= 0;
      $('[data-a=fwd]', this.el).disabled = $('[data-a=last]', this.el).disabled = k >= n;
    }
  }
  tick(now) {
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000); this.last = now;
    if (!this.playing || !this.mod || this.err || document.hidden) return;
    if (this.meta.still) return;                     // a sketch that does not animate is drawn on change only
    this.t += dt;
    if (!this.slow || now >= this.nextAt) { this.draw(); this.frame++; this.nextAt = now + 250; }
  }
}

/* ---------- reference cards: papers, projects and specifications the book cites ---------- */
function refCard(id) {
  const r = BOOK.refs[id]; if (!r) return '';
  const where = BOOK.chapters.filter((c) => (c.refs || []).includes(id));
  return `<div class="refcard"><div class="demo">
    <span class="lib">${esc(r.kind || 'reference')}${r.year ? ' · ' + esc(r.year) : ''}</span>
    <h2>${esc(r.title)}</h2>
    ${r.authors ? `<p class="tag">${esc(r.authors)}</p>` : ''}
    ${r.about ? `<p>${esc(r.about)}</p>` : ''}
    <div class="links">${(r.links || []).map(([u, t]) => `<a class="btn${t === r.links[0][1] ? ' primary' : ''}" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)} ↗</a>`).join(' ')}</div>
    ${where.length ? `<h3>In this book</h3><ul>${where.map((c) => `<li><button data-go="${esc(c.n)}">${esc(label(c))}: ${esc(c.title)}</button></li>`).join('')}</ul>` : ''}
    <button class="btn sm close" data-close-ref>Close</button>
  </div></div>`;
}

/* ---------- shell ---------- */
const docEl = $('#doc'), contents = $('#contents'), benchpane = $('#benchpane');
const bench = new Bench($('#bench'));
let current = null;
function renderContents() {
  const html = [];
  for (const p of BOOK.parts) {
    const chs = BOOK.chapters.filter((c) => c.part === p.id);
    if (!chs.length) continue;
    html.push(`<div class="part"><b>${esc(p.id)}</b>${esc(p.title)}</div>`);
    for (const c of chs) {
      html.push(`<button class="citem" data-go="${esc(c.n)}"><span class="n">${c.n === 0 ? 'P' : c.label ? '' : esc(c.n)}</span><span>${esc(c.title)}</span><small>${esc(c.about)}</small></button>`);
      html.push(`<div class="secs">${c.toc.map((t) => `<a href="#ch${esc(c.n)}-${esc(t.id)}" data-sec="${esc(t.id)}">${esc(t.text)}</a>`).join('')}</div>`);
    }
  }
  contents.innerHTML = html.join('');
  const menu = $('#chapmenu');
  menu.innerHTML = BOOK.parts.map((p) => { const chs = BOOK.chapters.filter((c) => c.part === p.id); return chs.length ? `<div class="grp">${p.id ? esc(p.id) + ' · ' : ''}${esc(p.title)}</div>` + chs.map((c) => `<button data-go="${esc(c.n)}"><span class="pcode">${c.n === 0 ? 'P' : esc(c.n)}</span>${esc(c.title)}</button>`).join('') : ''; }).join('');
}
function show(n, sec) {
  const c = chapterBy(n) || BOOK.chapters[0];
  if (current !== c) {
    current = c;
    const part = BOOK.parts.find((p) => p.id === c.part);
    const i = BOOK.chapters.indexOf(c), prev = BOOK.chapters[i - 1], next = BOOK.chapters[i + 1];
    docEl.innerHTML = `<article class="doc"><p class="eyebrow"><b>${esc(label(c))}</b>${c.part ? ` · Part ${esc(c.part)}` : ''} · ${esc(part ? part.title : '')}</p>${c.draft ? `<p class="draft">${c.draft}</p>` : ''}${c.html}
      <div class="pager">${prev ? `<button data-go="${esc(prev.n)}"><small>${esc(label(prev))}</small>${esc(prev.title)}</button>` : '<span></span>'}${next ? `<button class="next" data-go="${esc(next.n)}"><small>${esc(label(next))}</small>${esc(next.title)}</button>` : ''}</div></article>`;
    $$('.citem', contents).forEach((b) => b.classList.toggle('on', b.dataset.go === String(c.n)));
    $('.chapbtn .pcode').textContent = c.n === 0 ? 'P' : c.label ? '' : c.n;
    $('.chapbtn .ptitle').textContent = c.title;
    const ids = c.sketches.filter((id) => BOOK.sketches[id]);
    bench.choices(ids.length ? ids : Object.keys(BOOK.sketches));
    if (ids.length && !ids.includes(bench.id)) bench.open(ids[0]);
    else if (!bench.id) bench.open(Object.keys(BOOK.sketches)[0]);
    $$('figure.walk', docEl).forEach((f) => walkTo(f, 0));
    watchSections();
    document.title = `${c.title} · ${BOOK.title}`;
  }
  const target = sec ? document.getElementById(sec) : null;
  if (target) target.scrollIntoView({ block: 'start' }); else docEl.scrollTop = 0;
}
let secObs = null;
function watchSections() {
  if (secObs) secObs.disconnect();
  const links = new Map($$('.citem.on + .secs a', contents).map((a) => [a.dataset.sec, a]));
  secObs = new IntersectionObserver((es) => { for (const en of es) if (en.isIntersecting) { const a = links.get(en.target.id); if (a) { links.forEach((x) => x.classList.toggle('on', x === a)); } } }, { root: docEl, rootMargin: '0px 0px -75% 0px' });
  $$('.doc h2[id]', docEl).forEach((h) => secObs.observe(h));
}
function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  const m = h.match(/^ch([0-9A-Z]+)(?:-(.+))?$/);
  if (current && /^play\b/.test(h)) return;            // a page an extension shows over the book
  if (m) show(m[1], m[2]); else show(store.get('last') ?? BOOK.chapters[0].n);
  if (current) store.set('last', current.n);
}
window.addEventListener('hashchange', route);

/* ---------- clicks: chapter buttons, lab links, references, the menu, the phone bench ---------- */
function openBench() { benchpane.classList.add('open'); $('.benchbtn').classList.add('on'); }
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) { e.preventDefault(); location.hash = 'ch' + go.dataset.go; $('#chapmenu').hidden = true; return; }
  const sec = e.target.closest('.secs a');
  if (sec) return;
  if (e.target.closest('.chapbtn')) { const m = $('#chapmenu'); m.hidden = !m.hidden; return; }
  if (!e.target.closest('#chapmenu')) $('#chapmenu').hidden = true;
  if (e.target.closest('.benchbtn')) { benchpane.classList.toggle('open'); e.target.closest('.benchbtn').classList.toggle('on', benchpane.classList.contains('open')); return; }
  if (e.target.closest('[data-close-ref]')) { $('#refs').innerHTML = ''; return; }
  const a = e.target.closest('a[data-lab]');
  if (!a) return;
  e.preventDefault();
  const m = a.dataset.lab.match(/^lab:([a-z]+)\?(.*)$/); if (!m) return;
  const q = Object.fromEntries(m[2].split('&').map((kv) => kv.split('=').map(decodeURIComponent)));
  if (m[1] === 'sketch') { const { id, ...rest } = q; $('#refs').innerHTML = ''; bench.open(id, rest); openBench(); benchpane.scrollTop = 0; }
  else if (m[1] === 'play') { const { id, ...rest } = q; location.hash = 'play-' + id + Object.entries(rest).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join(''); }
  else if (m[1] === 'book') location.hash = 'ch' + q.ch + (q.sec ? '-' + q.sec : '');
  else if (m[1] === 'demo' || m[1] === 'ref') { $('#refs').innerHTML = refCard(q.id); openBench(); benchpane.scrollTop = 0; }
});

/* ---------- walkthroughs: one frame at a time; Prev, Next, the dots and the arrow keys ---------- */
function walkTo(fig, i) {
  const frames = $$('.walk-frame', fig), n = frames.length; i = Math.max(0, Math.min(n - 1, i));
  frames.forEach((f, j) => { f.hidden = j !== i; });
  $$('.walk-dots button', fig).forEach((d, j) => d.classList.toggle('on', j === i));
  $('[data-w=prev]', fig).disabled = i === 0; $('[data-w=next]', fig).disabled = i === n - 1;
  fig.dataset.i = i;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-w]'); if (!b) return;
  const fig = b.closest('figure.walk'); if (!fig) return;
  const i = +(fig.dataset.i || 0);
  walkTo(fig, b.dataset.w === 'go' ? +b.dataset.i : b.dataset.w === 'next' ? i + 1 : i - 1);
});
document.addEventListener('keydown', (e) => {
  const fig = e.target.closest && e.target.closest('figure.walk'); if (!fig) return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); walkTo(fig, +(fig.dataset.i || 0) + (e.key === 'ArrowRight' ? 1 : -1)); }
});

renderContents();
route();
(function loop(now) { bench.tick(now); requestAnimationFrame(loop); })(performance.now());
}
