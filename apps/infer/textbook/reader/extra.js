// reader/extra.js: what this book adds to the shared reader at build time: anchors on every definition, an index page made from
// the glossary and the code listings, and the search panel. Adding an anchor never changes the text.
const fs = require('fs'), path = require('path');
const THUMB = { '02-engine/makeplan': 9, '03-ir/ssa': 4, '03-ir/cancel': 64, '03-ir/reach': 60, '03-ir/bugs': 200, '03-ir/types': 6, '02-engine/order': 4, '02-engine/bytes': 6, '02-engine/engine': 3 };   // the step a small picture shows
const slug = (t) => t.toLowerCase().replace(/[–—]/g, '-').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const strip = (h) => h.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
module.exports = function extra(book, { esc, glossary }) {
  // 0. at the end of each chapter: what else there is to play with (on the screen only)
  const plays = Object.entries(book.plays).map(([k, p]) => ({ id: k.slice(5), ...p })), own = (c) => Object.entries(book.sketches).filter(([, s]) => s.chapter === c.n);
  for (const c of book.chapters) if (own(c).length) c.html += `<div class="more-play"><h2 id="more">More to try</h2><p>Pictures for this chapter: ${own(c).map(([id, s]) => `<a href="#" data-lab="lab:sketch?id=${id}">${esc(s.title)}</a>`).join(', ')}.</p><p>Playgrounds: ${plays.filter((p) => p.chapters.includes(c.n)).map((p) => `<a href="#play-${p.id}">${esc(p.title)}</a>`).join(', ')}.</p></div>`;
  // 1. terms: the first bold use is the definition
  const entries = [];
  for (const [term, spell, opts = {}] of glossary) {
    const whole = new RegExp(`^(?:${spell})$`, opts.cs ? '' : 'i'); let def = null;
    for (const c of book.chapters) { c.html = c.html.replace(/<(?:b|strong)>([^<]*)<\/(?:b|strong)>/g, (all, t) => { if (def || !whole.test(t.trim())) return all; def = { c, id: 'ix-' + slug(term) }; return `<strong class="ix" id="${def.id}">${t}</strong>`; }); if (def) break; }
    if (!def) throw new Error(`index: no definition of ${term}`);
    entries.push({ name: term, kind: 'term', def, use: new RegExp(`\\b(?:${spell})\\b`, opts.cs ? 'g' : 'gi') });
  }
  // 2. functions: named in a listing at the start of a line
  const seen = new Set();
  for (const c of book.chapters) c.html = c.html.replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/g, (pre) => {
    const names = [...strip(pre).matchAll(/^(?:function\*? (\w+)\(|const (\w+) = (?:tk\.ir|\(|\{))/gm)].map((m) => m[1] || m[2]).filter((n) => n && !seen.has(n) && n.length > 1);
    if (!names.length) return pre; const ids = names.map((n) => { seen.add(n); const id = 'fn-' + slug(n) + '-' + c.n; entries.push({ name: n, kind: 'function', def: { c, id }, use: new RegExp(`\\b${n}\\b`, 'g') }); return id; });
    return ids.map((id, k) => `<a id="${id}" class="fn-anchor" data-fn="${names[k]}"></a>`).join('') + pre;
  });
  // 3. where each is mentioned, by section
  const sections = book.chapters.flatMap((c) => c.html.split(/(?=<h2\b)/).map((h) => { const m = h.match(/^<h2[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/); return { c, id: m && m[1], no: m ? (strip(m[2]).match(/^([\dP]+\.\d+)/) || [])[1] : null, text: strip(h), html: h }; })).filter((s) => s.no);
  const link = (s) => `<a href="#ch${s.c.n}-${s.id}">${s.no}</a>`;
  const row = (e) => {
    const at = sections.find((s) => s.html.includes(`id="${e.def.id}"`)), rest = sections.filter((s) => s !== at && (s.text.match(e.use) || []).length), n = sections.reduce((k, s) => k + (s.text.match(e.use) || []).length, 0);
    return `<li><a class="ixt${e.kind === 'function' ? ' fn' : ''}" href="#ch${e.def.c.n}-${e.def.id}">${esc(e.name)}</a> <b>${at ? link(at) : 'P'}</b>${rest.length ? ', ' + rest.slice(0, 9).map(link).join(', ') + (rest.length > 9 ? ' …' : '') : ''} <a href="#" class="ixn" data-ixq="${esc(e.name)}" title="Search for it">${n}×</a></li>`;
  };
  const list = (kind) => { const es = entries.filter((e) => e.kind === kind).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())), by = new Map(); for (const e of es) { const L = e.name[0].toUpperCase(); (by.get(L) || by.set(L, []).get(L)).push(e); } return [...by].map(([L, xs]) => `<h3>${esc(L)}</h3><ul>${xs.map(row).join('')}</ul>`).join(''); };
  const terms = entries.filter((e) => e.kind === 'term').length;
  const html = `<h1>Index</h1><p class="lead">The ${terms} terms the book defines and the ${entries.length - terms} functions its listings show. A name leads to its definition, the bold number is the section that contains it, and the other numbers are sections that use it. The count at the end opens a search.</p><div class="ixcols"><h2 id="terms">Terms</h2>${list('term')}<h2 id="functions">Functions</h2>${list('function')}</div>`;
  const gallery = `<h1>Playgrounds and pictures</h1><p class="lead">Everything in the book that you can take hold of. The playgrounds are open: you write or draw something, and the book’s compiler deals with it. The pictures each show one idea, with controls.</p><h2 id="playgrounds">Playgrounds</h2><div class="gal-play">${plays.map((p) => `<a href="#play-${p.id}"><b>${esc(p.title)}</b><span>${esc(p.short)}</span></a>`).join('')}</div>`
    + book.chapters.filter((c) => own(c).length).map((c) => `<h2 id="pictures-${c.n}">Pictures for Chapter ${c.n}: ${esc(c.title)}</h2><div class="gal-pic">${own(c).map(([id, s]) => `<a href="#" data-lab="lab:sketch?id=${id}"><canvas data-thumb="${id}"${THUMB[id] !== undefined ? ` data-step="${THUMB[id]}"` : ''} width="320" height="215" aria-hidden="true"></canvas><b>${esc(s.title)}</b></a>`).join('')}</div>`).join('');
  book.parts.push({ id: '', title: 'Reference' });
  const pics = book.chapters.filter((c) => own(c).length).map((c) => ({ id: `pictures-${c.n}`, text: `Pictures for Chapter ${c.n}` }));
  book.chapters.push({ n: 'L', slug: 'play', label: 'Playgrounds', index: true, screenOnly: true, part: '', title: 'Playgrounds and pictures', about: `${plays.length} open playgrounds and ${Object.keys(book.sketches).length} pictures with controls.`, html: gallery, toc: [{ id: 'playgrounds', text: 'Playgrounds' }, ...pics], sketches: [], refs: [], draft: '' });
  book.chapters.push({ n: 'X', slug: 'index', label: 'Index', index: true, part: '', title: 'Index', about: 'Every term and function, with the sections that define and use it.', html, printHtml: html.replace(' The count at the end opens a search.', ''), toc: [{ id: 'terms', text: 'Terms' }, { id: 'functions', text: 'Functions' }], sketches: [], refs: [], draft: '' });
  return { css: ['extra.css', 'play.css'].map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n'), js: ['search.js', 'play.js'].map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n'), bar: '<button class="btn sm playbtn" data-go="L" title="Playgrounds and pictures">Play</button><button class="btn sm srchbtn" title="Search the book (/)" aria-keyshortcuts="/">Search</button>' };
};
