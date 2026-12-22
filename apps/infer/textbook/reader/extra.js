// reader/extra.js: what this book adds to the shared reader at build time: anchors on every definition, an index page made from
// the glossary and the code listings, and the search panel. Adding an anchor never changes the text.
const fs = require('fs'), path = require('path');
const slug = (t) => t.toLowerCase().replace(/[–—]/g, '-').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const strip = (h) => h.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
module.exports = function extra(book, { esc, glossary }) {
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
  book.parts.push({ id: '', title: 'Reference' });
  book.chapters.push({ n: 'X', slug: 'index', label: 'Index', index: true, part: '', title: 'Index', about: 'Every term and function, with the sections that define and use it.', html, printHtml: html.replace(' The count at the end opens a search.', ''), toc: [{ id: 'terms', text: 'Terms' }, { id: 'functions', text: 'Functions' }], sketches: [], refs: [], draft: '' });
  return { css: fs.readFileSync(path.join(__dirname, 'extra.css'), 'utf8'), js: fs.readFileSync(path.join(__dirname, 'search.js'), 'utf8'), bar: '<button class="btn sm srchbtn" title="Search the book (/)" aria-keyshortcuts="/">Search</button>' };
};
