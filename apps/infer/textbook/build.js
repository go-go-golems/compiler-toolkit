#!/usr/bin/env node
// build.js: chapters, sketches, libraries and references into dist/book.json and dist/index.html (one page). The reader,
// its renderer and its styles are the ones os/textbook uses.
process.env.BOOK_ROOT = __dirname;
const fs = require('fs'), path = require('path');
const SHARED = path.resolve(__dirname, '../../../os/textbook');
require(path.join(SHARED, 'harness/book-require.js'));
const katex = require('katex');
const MD = require(path.join(SHARED, 'reader/renderer.js'));
const plan = require('./plan.js'), REFS = require('./refs.js');
const D = (...p) => path.join(__dirname, ...p), read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const tex = (src, display) => katex.renderToString(src, { displayMode: !!display, output: 'mathml', throwOnError: true, strict: false });
const R = MD.makeRenderer({ tex });

function walkHtml(id, cap) {
  const w = require(D('figs', id + '.js'))();
  const frames = w.frames.map((f, i) => `<div class="walk-frame"${i ? ' hidden' : ''}>${R.sanitizeSvg(f.svg)}<p class="walk-cap"><span class="walk-k">${i + 1} / ${w.frames.length}</span> ${R.inline(f.caption)}</p></div>`).join('');
  return `<figure class="fig walk" tabindex="0"><div class="walk-bar"><span class="walk-title">${MD.esc(w.title)}</span><span class="walk-dots">${w.frames.map((_, i) => `<button${i ? '' : ' class="on"'} data-w="go" data-i="${i}" aria-label="frame ${i + 1}"></button>`).join('')}</span><button class="btn sm" data-w="prev" disabled>Prev</button><button class="btn sm" data-w="next">Next</button></div><div class="walk-frames">${frames}</div>${cap ? `<figcaption>${R.inline(cap)}</figcaption>` : ''}</figure>`;
}
function renderChapter(md) {
  const walks = [], lines = md.split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    if (/^<!--\s*(fig|code):[\w./#-]+\s*-->\s*$/.test(L)) continue;
    const w = L.match(/^<!--\s*walk:([\w/-]+)\s*-->\s*$/);
    if (w) {
      let j = i + 1; while (j < lines.length && /^\s*$/.test(lines[j])) j++;
      const cap = []; if (/^\*\*Walkthrough/.test(lines[j] || '')) { while (j < lines.length && !/^\s*$/.test(lines[j])) cap.push(lines[j++].trim()); i = j - 1; }
      walks.push(walkHtml(w[1], cap.join(' '))); out.push('', `WALKTHROUGH${walks.length - 1}PLACEHOLDER`, ''); continue;
    }
    out.push(L);
  }
  let { html, toc } = R.render(out.join('\n'));
  // in an exercise, what follows *Why?* is folded away until the reader asks for it; the printed edition shows it
  html = html.replace(/<p>((?:(?!<\/p>)[^])*?)\s*<(?:em|i)>Why\?<\/(?:em|i)>\s*([^]*?)<\/p>/g, (all, q, a) => !/Exercise\./.test(q) ? all : `<p>${q}</p><details class="why"><summary>Why?</summary><p>${a}</p></details>`);
  return { html: html.replace(/<p>WALKTHROUGH(\d+)PLACEHOLDER<\/p>/g, (_, k) => walks[+k]), toc };
}
const sketchFiles = (slug) => (fs.existsSync(D('sketches', slug)) ? fs.readdirSync(D('sketches', slug)).filter((f) => f.endsWith('.js')).sort() : []);

const PLAYS = ['network', 'compiler', 'kernel', 'draw', 'graph', 'bytes', 'fuzz', 'sums', 'race', 'gpu', 'loops', 'tuner', 'quant', 'memory', 'serve', 'parts', 'capture', 'write', 'hunt', 'scratch'];   // play/*.js, in the order of the list
function build() {
  const book = { id: plan.id, title: plan.title, subtitle: plan.subtitle, parts: plan.parts, chapters: [], sketches: {}, plays: {}, libs: {}, refs: REFS };
  for (const f of PLAYS) { const src = read(D('play', f + '.js')); book.plays['play/' + f] = { src, ...require(D('play', f + '.js')).meta }; }
  for (const f of fs.readdirSync(D('lib'))) if (f.endsWith('.js') && !/^ctk(\.bundle)?\.js$/.test(f)) book.libs['lib/' + f.slice(0, -3)] = read(D('lib', f));
  const status = JSON.parse(read(D('work', 'status.json')));          // { slug: 'draft' | 'reviewed' }: what the reader shows
  for (const c of plan.chapters) {
    if (!(c.slug in status)) continue;
    const md = require('./tools/fill.js').fill(read(D('chapters', c.slug + '.md'))), { html, toc } = renderChapter(md), sketches = [];
    for (const f of sketchFiles(c.slug)) {
      const id = `${c.slug}/${f.slice(0, -3)}`, meta = require(D('sketches', c.slug, f)).meta || {};
      book.sketches[id] = { src: read(D('sketches', c.slug, f)), title: meta.title || id, about: meta.about || '', chapter: c.n }; sketches.push(id);
    }
    const linked = [...md.matchAll(/lab:sketch\?id=([\w/-]+)/g)].map((m) => m[1]);
    const refs = [...new Set([...md.matchAll(/lab:demo\?id=([\w.-]+)/g)].map((m) => m[1]))];
    for (const r of refs) if (!REFS[r]) throw new Error(`${c.slug}: unknown reference ${r}`);
    book.chapters.push({ n: c.n, slug: c.slug, part: c.part, title: c.title, about: c.about, html, toc, refs,
      sketches: [...new Set([...linked, ...sketches])].filter((id) => sketches.includes(id)), draft: status[c.slug] === 'draft' ? 'First draft. A student review and one revision follow.' : '' });
  }
  const extra = fs.existsSync(D('reader', 'extra.js')) ? require(D('reader', 'extra.js'))(book, { esc: MD.esc, glossary: require('./glossary.js') }) : { css: '', js: '', bar: '' };
  fs.mkdirSync(D('dist'), { recursive: true });
  fs.writeFileSync(D('dist', 'book.json'), JSON.stringify(book));
  const css = [read(SHARED, 'reader/kiln.css'), read(SHARED, 'reader/reader.css'), extra.css].join('\n');
  const pdf = fs.existsSync(D('work', 'pdf.json')) ? JSON.parse(read(D('work', 'pdf.json'))) : null;
  const pdfLink = pdf ? `<a class="btn sm pdfx" href="${MD.esc(pdf.url)}" target="_blank" rel="noopener" data-filename="${MD.esc(pdf.filename)}" title="Printed edition: ${pdf.pages} pages, ${pdf.mb} MB, built ${MD.esc(pdf.built)}">PDF</a>` : '';
  const script = (s) => `<script>${s.replace(/<\/script/gi, '<\\/script')}</script>`;
  const page = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${MD.esc(plan.title)}</title>
<meta name="claude:search" content="${MD.esc(plan.search)}">
<style>${css}</style></head><body>
<header class="bar"><div class="brand">${MD.esc(plan.title)} <i>${MD.esc(plan.subtitle)}</i></div><button class="chapbtn" aria-haspopup="true"><span class="pcode">1</span><span class="ptitle"></span><span class="caret">▾</span></button><div class="menu chapmenu" id="chapmenu" hidden></div><div class="grow"></div>${extra.bar}${pdfLink}<button class="btn sm benchbtn" aria-controls="benchpane">Bench</button></header>
<div id="work"><nav class="pane" id="contents" aria-label="Contents"></nav><main class="pane" id="doc"></main><aside class="pane" id="benchpane" aria-label="Bench"><div id="refs"></div><div class="bench" id="bench"></div></aside></div>
<script type="application/json" id="book">${JSON.stringify(book).replace(/</g, '\\u003c')}</script>
${script(read(SHARED, 'reader/renderer.js'))}
${fs.existsSync(D('lib', 'ctk.bundle.js')) ? script(read(D('lib', 'ctk.bundle.js'))) : ''}
${fs.existsSync(D('lib', 'mid.bundle.js')) ? script(read(D('lib', 'mid.bundle.js'))) : ''}
${script(read(SHARED, 'reader/reader.js'))}
${extra.js ? script(extra.js) : ''}
${pdf ? script(read(SHARED, 'exporter/export-button.js')) : ''}
</body></html>`;
  fs.writeFileSync(D('dist', 'index.html'), page);
  return { bytes: page.length, chapters: book.chapters.length, sketches: Object.keys(book.sketches).length };
}
if (require.main === module) console.log(build()); else module.exports = { build, renderChapter };
