// reader/search.js: full-text search over the book, after the "Search and Index for Interactive Textbooks" handbook: block
// passages, one walk shared by the index and the page, identifiers kept whole, a light stemmer, BM25 with a lift for
// definitions and headings. Everything runs in the page; nothing is stored in the book's data.
{
const BOOK = JSON.parse(document.getElementById('book').textContent), $ = (s, el = document) => el.querySelector(s), esc = window.KilnMD.esc;
const BLOCKS = 'p, li, h1, h2, h3, h4, figcaption, td, th, pre', NOT_TEXT = '.eyebrow, .draft, .pager, .walk-bar, .chaptoc, svg, math annotation';
const label = (c) => c.label || (c.n === 0 ? 'Preface' : `Chapter ${c.n}`);
/* passages: the same walk numbers them in the index and in the page */
const isLeaf = (el) => !el.querySelector(BLOCKS);
function walkPassages(root, cb) {
  let n = 0; const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, { acceptNode: (el) => (el.matches(NOT_TEXT) ? NodeFilter.FILTER_REJECT : el.matches(BLOCKS) && isLeaf(el) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
  for (let el = w.nextNode(); el; el = w.nextNode()) cb(el, n++);
}
const textOf = (el) => el.textContent.replace(/\s+/g, ' ').trim();
/* words */
const TOK = /\p{N}+(?:[.,]\p{N}+)+|[\p{L}\p{N}_]+(?:(?:[-'’–])[\p{L}\p{N}_]+)*/gu, STOP = new Set('a an and are as at be but by can do for from has have if in into is it its may not of on or so such that the their them then there these they this those to was we were what when which will with would how why does you your'.split(' '));
const norm = (raw) => { let t = raw.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/’/g, "'").replace(/–/g, '-'); return t.endsWith("'s") ? t.slice(0, -2) : t; };
const undouble = (w) => (/([bdgmnprt])\1$/.test(w) ? w.slice(0, -1) : w);
function stem(w) {
  if (w.length <= 3 || !/^[a-z]+$/.test(w)) return w;
  if (w.endsWith('ies') && w.length > 4) w = w.slice(0, -3) + 'y'; else if (/(sses|xes|ches|shes|zes)$/.test(w)) w = w.slice(0, -2); else if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing')) w = undouble(w.slice(0, -3)); else if (w.length > 4 && w.endsWith('ed') && !w.endsWith('eed')) w = undouble(w.slice(0, -2));
  return w.length > 4 && w.endsWith('e') ? w.slice(0, -1) : w;
}
// tokens with positions; a compound is indexed whole and as its parts, and so is a camelCase name
function* tokens(text) { let pos = 0; for (const m of text.matchAll(TOK)) { const t = norm(m[0]), parts = m[0].split(/[-–_]|(?<=\p{Ll})(?=\p{Lu})/u).map(norm).filter(Boolean); yield { t, pos, at: m.index, len: m[0].length }; if (parts.length > 1) { for (const p of parts) yield { t: p, pos: pos++, at: m.index, len: m[0].length }; } else pos++; } }
// the functions a listing defines: reader/extra.js put an anchor per name before it
const listed = (el) => { const out = []; for (let a = el.previousElementSibling; a && a.matches('.fn-anchor'); a = a.previousElementSibling) out.push(a.dataset.fn); return out; };
/* the inverted index, built when search is first opened */
let IX = null;
function build() {
  const P = [], post = new Map(), stems = new Map(); let total = 0;
  for (const c of BOOK.chapters) {
    if (c.index) continue; const tpl = document.createElement('template'); tpl.innerHTML = `<div>${c.html}</div>`; let sec = null;
    walkPassages(tpl.content.firstChild, (el, n) => {
      if (el.tagName === 'H2') sec = { id: el.id, text: textOf(el) };
      const text = textOf(el); if (!text) return; const i = P.length, toks = [...tokens(text)]; total += toks.length;
      P.push({ c, n, sec, text, len: toks.length, heading: /^H/.test(el.tagName), code: el.tagName === 'PRE', defs: [...[...el.querySelectorAll('strong.ix')].map((s) => s.textContent), ...listed(el)].map((s) => [...tokens(s)].map((k) => stem(k.t))[0] === undefined ? '' : (/^[\w$]+$/.test(s) ? stem(norm(s)) : [...tokens(s)].map((k) => stem(k.t)).join(' '))) });
      for (const k of toks) { let e = post.get(k.t); if (!e) { post.set(k.t, e = new Map()); const s = stem(k.t); (stems.get(s) || stems.set(s, []).get(s)).push(k.t); } (e.get(i) || e.set(i, []).get(i)).push(k.pos); }
    });
  }
  IX = { P, post, stems, avg: total / P.length };
}
/* queries: words and "phrases", all required if any passage has them all; the last word may be unfinished */
function units(q) {
  const out = []; for (const m of q.matchAll(/"([^"]*)"?|\S+/g)) { const ph = m[1] !== undefined, ws = [...new Map([...tokens(ph ? m[1] : m[0])].map((k) => [k.pos + ':' + k.at, k])).values()].map((k) => k.t); if (!ws.length) continue; if (ph) out.push({ words: ws, phrase: true }); else for (const w of [...tokens(m[0])].slice(0, 1)) out.push({ words: [w.t] }); }
  return out;
}
function expand(w, last) {
  const m = new Map(); if (IX.post.has(w)) m.set(w, 1); for (const o of IX.stems.get(stem(w)) || []) if (!m.has(o)) m.set(o, 0.85);
  if (last && !m.size) for (const o of [...IX.post.keys()].filter((k) => k.startsWith(w)).sort((a, b) => IX.post.get(b).size - IX.post.get(a).size).slice(0, 60)) m.set(o, 0.6); return m;
}
function hitsOf(u, last) {
  const each = u.words.map((w, k) => { const h = new Map(); for (const [t, wt] of expand(w, last && k === u.words.length - 1)) for (const [i, pos] of IX.post.get(t)) { const e = h.get(i) || h.set(i, { tf: 0, pos: new Set() }).get(i); e.tf += wt * pos.length; pos.forEach((p) => e.pos.add(p)); } return h; });
  if (each.length === 1) return each[0]; const out = new Map();
  for (const [i, h] of each[0]) { const pos = new Set([...h.pos].filter((p) => each.every((e, k) => e.get(i)?.pos.has(p + k)))); if (pos.size) out.set(i, { tf: pos.size, pos }); } return out;
}
function search(q) {
  if (!IX) build(); const us = units(q); if (!us.length) return null; const open = !/\s$/.test(q) && !/"$/.test(q), some = us.some((u) => u.phrase || !STOP.has(u.words[0]));
  us.forEach((u, k) => { u.hits = hitsOf(u, open && k === us.length - 1); u.opt = some && !u.phrase && STOP.has(u.words[0]); u.w = u.phrase ? 1.6 : u.opt ? 0.2 : 1; });
  const req = us.filter((u) => !u.opt); let ids = [...req[0].hits.keys()].filter((i) => req.every((u) => u.hits.has(i))), any = false; if (!ids.length && req.length > 1) { any = true; ids = [...new Set(req.flatMap((u) => [...u.hits.keys()]))]; }
  const N = IX.P.length, key = req.flatMap((u) => u.words).map(stem).join(' '), codeish = /[_.(]|[a-z][A-Z]/.test(q);
  const res = ids.map((i) => {
    const p = IX.P[i]; let s = 0; for (const u of us) { const h = u.hits.get(i); if (!h) continue; const df = u.hits.size; s += Math.log(1 + (N - df + 0.5) / (df + 0.5)) * h.tf * 2.2 / (h.tf + 1.2 * (0.25 + 0.75 * p.len / IX.avg)) * u.w; }
    let near = 1; for (let k = 1; k < us.length; k++) { const a = us[k - 1].hits.get(i), b = us[k].hits.get(i); if (a && b) { if ([...a.pos].some((x) => b.pos.has(x + 1))) near += 0.6; else if ([...a.pos].some((x) => [...b.pos].some((y) => Math.abs(x - y) <= 4))) near += 0.25; } }
    const def = p.defs.includes(key) ? 3 : p.defs.some((d) => key.split(' ').every((w) => d.split(' ').includes(w))) ? 1.7 : 1; return { p, s: s * near * def * (p.heading ? 1.8 : 1) * (p.code && !codeish ? 0.7 : 1), def: def === 3 };
  }).sort((a, b) => b.s - a.s);
  return { res, any, words: new Set(us.filter((u) => !u.opt).flatMap((u, k, a) => u.words.flatMap((w, j) => [...expand(w, open && k === a.length - 1 && j === u.words.length - 1).keys()]))) };
}
/* what a result shows: about 160 characters around the first matching words, with the words marked */
function snippet(p, words) {
  const hit = [...tokens(p.text)].filter((k) => words.has(k.t)), first = hit.length ? hit[0].at : 0; let a = Math.max(0, first - 50), b = Math.min(p.text.length, a + 170); if (a) a = p.text.indexOf(' ', a) + 1; if (b < p.text.length) b = p.text.lastIndexOf(' ', b);
  let out = '', at = a; for (const k of hit) { if (k.at < at || k.at + k.len > b) continue; out += esc(p.text.slice(at, k.at)) + `<mark>${esc(p.text.slice(k.at, k.at + k.len))}</mark>`; at = k.at + k.len; } return (a ? '… ' : '') + out + esc(p.text.slice(at, b)) + (b < p.text.length ? ' …' : '');
}
/* the panel */
const panel = document.createElement('div'); panel.className = 'srch'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Search the book');
panel.innerHTML = '<div class="srch-box"><div class="srch-top"><input class="field" type="search" placeholder="Search the book: a word, a function, or &quot;an exact phrase&quot;" aria-label="Search the book" autocomplete="off" spellcheck="false"><button class="btn sm" data-srch="close">Close</button></div><div class="srch-n" aria-live="polite"></div><div class="srch-res"></div></div>';
document.body.appendChild(panel); const inp = $('input', panel), out = $('.srch-res', panel), num = $('.srch-n', panel); let shown = [], words = new Set(), back = null;
function open() { back = document.activeElement; panel.hidden = false; if (!IX) build(); inp.select(); inp.focus(); render(); }
function close() { panel.hidden = true; if (back && back.isConnected) back.focus(); }
function render() {
  const q = inp.value, r = q.trim() ? search(q) : null; shown = r ? r.res.slice(0, 40) : []; words = r ? r.words : new Set();
  num.textContent = !q.trim() ? `${IX.P.length} passages in ${BOOK.chapters.filter((c) => !c.index).length} chapters` : !shown.length ? 'Nothing found. Try fewer or shorter words.' : `${r.res.length} passage${r.res.length > 1 ? 's' : ''}${r.any ? ' with some of the words; none has them all' : ''}${r.res.length > 40 ? '; the best 40 are shown' : ''}`;
  out.innerHTML = shown.map((x, i) => `<button data-hit="${i}"><span class="w">${esc(label(x.p.c))}${x.p.sec ? ' · ' + esc(x.p.sec.text) : ''}${x.def ? ' · <b>definition</b>' : x.p.heading ? ' · heading' : x.p.code ? ' · code' : ''}</span><span class="t${x.p.code ? ' code' : ''}">${snippet(x.p, words)}</span></button>`).join('');
}
let timer = 0; inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 60); });
/* landing: open the chapter, find the passage by its number, mark the words */
const HL = window.CSS && CSS.highlights && window.Highlight ? new Highlight() : null; if (HL) CSS.highlights.set('srch', HL);
function mark(el) { if (HL) HL.clear(); if (!HL || !el) return; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let t = w.nextNode(); t; t = w.nextNode()) for (const k of tokens(t.data)) if (words.has(k.t)) { const r = new Range(); r.setStart(t, k.at); r.setEnd(t, k.at + k.len); HL.add(r); } }
function go(hit) {
  const p = hit.p, doc = $('#doc'), land = () => { let el = null; walkPassages($('.doc', doc), (e, n) => { if (n === p.n) el = e; }); if (!el) return; const w = el.closest('.walk-frame'); if (w && w.hidden) $(`[data-w=go][data-i="${[...w.parentElement.children].indexOf(w)}"]`, w.closest('figure')).click(); el.scrollIntoView({ block: 'center' }); el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); mark(el); };
  close(); const h = `ch${p.c.n}`; if (location.hash.slice(1).split('-')[0] === h) land(); else { addEventListener('hashchange', () => setTimeout(land, 30), { once: true }); location.hash = h; }
}
document.addEventListener('click', (e) => { if (e.target.closest('.srchbtn')) { open(); return; } if (e.target === panel || e.target.closest('[data-srch=close]')) { close(); return; } const b = e.target.closest('[data-hit]'); if (b) go(shown[+b.dataset.hit]); const ix = e.target.closest('a[data-ixq]'); if (ix) { e.preventDefault(); open(); inp.value = `"${ix.dataset.ixq}"`; render(); } });
document.addEventListener('keydown', (e) => {
  const typing = e.target.closest && e.target.closest('input, textarea, select');
  if (panel.hidden) { if ((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); open(); } else if (e.key === 'Escape' && HL) HL.clear(); return; }
  if (e.key === 'Escape') { e.preventDefault(); close(); } else if (e.key === 'Enter' && e.target === inp && shown[0]) { e.preventDefault(); go(shown[0]); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const all = [...out.children], i = all.indexOf(document.activeElement); const n = e.key === 'ArrowDown' ? i + 1 : i - 1; if (all.length) { e.preventDefault(); (n < 0 ? inp : all[Math.min(n, all.length - 1)]).focus(); } }
  else if (e.key === 'Tab') { const f = [inp, $('[data-srch=close]', panel), ...out.children], i = f.indexOf(document.activeElement), n = (i + (e.shiftKey ? f.length - 1 : 1)) % f.length; e.preventDefault(); f[n].focus(); }
});
window.bookSearch = (q) => (search(q) || { res: [] }).res.map((x) => ({ chapter: x.p.c.n, section: x.p.sec && x.p.sec.text, definition: x.def, text: x.p.text }));
}
