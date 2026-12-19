#!/usr/bin/env node
// build.js — chapters, sketches, libraries and references into dist/book.json and dist/index.html (one page).
//   node build.js            build everything listed in plan.js that has a chapter file
require('./harness/book-require.js');
const fs = require('fs'), path = require('path');
const katex = require('katex');
const MD = require('./reader/renderer.js');
const plan = require('./plan.js');
const REFS = require('./refs.js');
const ROOT = __dirname, D = (...p) => path.join(ROOT, ...p);

const tex = (src, display) => { try { return katex.renderToString(src, { displayMode: !!display, output: 'mathml', throwOnError: true, strict: false }); } catch (e) { throw new Error(`KaTeX: ${e.message} in ${src}`); } };
const R = MD.makeRenderer({ tex });

// a walkthrough generator returns { title, frames: [{ svg, caption }] }; the marker line <!-- walk:id --> places it
function walkHtml(id, cap) {
  const gen = require(D('figs', id + '.js'));
  const w = gen();
  const frames = w.frames.map((f, i) => `<div class="walk-frame"${i ? ' hidden' : ''}>${R.sanitizeSvg(f.svg)}<p class="walk-cap"><span class="walk-k">${i + 1} / ${w.frames.length}</span> ${R.inline(f.caption)}</p></div>`).join('');
  return `<figure class="fig walk" tabindex="0"><div class="walk-bar"><span class="walk-title">${MD.esc(w.title)}</span><span class="walk-dots">${w.frames.map((_, i) => `<button${i ? '' : ' class="on"'} data-w="go" data-i="${i}" aria-label="frame ${i + 1}"></button>`).join('')}</span><button class="btn sm" data-w="prev" disabled>Prev</button><button class="btn sm" data-w="next">Next</button></div><div class="walk-frames">${frames}</div>${cap ? `<figcaption>${R.inline(cap)}</figcaption>` : ''}</figure>`;
}

function renderChapter(md) {
  const walks = [];
  const lines = md.split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    if (/^<!--\s*fig:[\w/-]+\s*-->\s*$/.test(L)) continue;                       // figure markers: the svg follows
    const w = L.match(/^<!--\s*walk:([\w/-]+)\s*-->\s*$/);
    if (w) {
      let j = i + 1; while (j < lines.length && /^\s*$/.test(lines[j])) j++;
      const cap = []; if (/^\*\*Walkthrough/.test(lines[j] || '')) { while (j < lines.length && !/^\s*$/.test(lines[j])) cap.push(lines[j++].trim()); i = j - 1; }
      walks.push(walkHtml(w[1], cap.join(' ')));
      out.push('', `WALKTHROUGH${walks.length - 1}PLACEHOLDER`, ''); continue;
    }
    out.push(L);
  }
  let { html, toc } = R.render(out.join('\n'));
  html = html.replace(/<p>WALKTHROUGH(\d+)PLACEHOLDER<\/p>/g, (_, k) => walks[+k]);
  return { html, toc };
}

function build() {
  const book = { title: plan.title, subtitle: plan.subtitle, parts: plan.parts, chapters: [], sketches: {}, libs: {}, refs: REFS };
  for (const f of fs.readdirSync(D('lib'))) if (f.endsWith('.js') && f !== 'ctk.js' && f !== 'ctk.bundle.js') book.libs['lib/' + f.replace(/\.js$/, '')] = fs.readFileSync(D('lib', f), 'utf8');
  // work/status.json: { slug: 'draft' | 'reviewed' }; only chapters listed there are published
  const status = JSON.parse(fs.readFileSync(D('work', 'status.json'), 'utf8'));
  const LABEL = { draft: 'First draft, not yet reviewed.', reviewed: '' };
  for (const c of plan.chapters) {
    const file = D('chapters', c.slug + '.md');
    if (!fs.existsSync(file) || !(c.slug in status)) continue;
    c.draft = LABEL[status[c.slug]] ?? status[c.slug];
    const md = fs.readFileSync(file, 'utf8');
    const { html, toc } = renderChapter(md);
    const sdir = D('sketches', c.slug), sketches = [];
    if (fs.existsSync(sdir)) for (const f of fs.readdirSync(sdir).sort()) if (f.endsWith('.js')) {
      const id = `${c.slug}/${f.replace(/\.js$/, '')}`, src = fs.readFileSync(path.join(sdir, f), 'utf8');
      const meta = require(path.join(sdir, f)).meta || {};
      book.sketches[id] = { src, title: meta.title || id, about: meta.about || '', chapter: c.n };
      sketches.push(id);
    }
    // the order sketches are first linked in the text decides the select's order
    const linked = [...md.matchAll(/lab:sketch\?id=([\w/-]+)/g)].map((m) => m[1]);
    const order = [...new Set([...linked, ...sketches])].filter((id) => sketches.includes(id));
    const refs = [...new Set([...md.matchAll(/lab:demo\?id=([\w.-]+)/g)].map((m) => m[1]))];
    for (const r of refs) if (!REFS[r]) throw new Error(`${c.slug}: unknown reference ${r}`);
    book.chapters.push({ n: c.n, slug: c.slug, part: c.part, title: c.title, about: c.about, html, toc, sketches: order, refs, draft: c.draft || '' });
  }
  fs.mkdirSync(D('dist'), { recursive: true });
  fs.writeFileSync(D('dist', 'book.json'), JSON.stringify(book));
  const css = fs.readFileSync(D('reader', 'kiln.css'), 'utf8') + '\n' + fs.readFileSync(D('reader', 'reader.css'), 'utf8');
  const json = JSON.stringify(book).replace(/</g, '\\u003c');
  // the printed edition, if one has been uploaded (work/pdf.json, written after exporter/pdf.mjs and the upload)
  const pdf = fs.existsSync(D('work', 'pdf.json')) ? JSON.parse(fs.readFileSync(D('work', 'pdf.json'), 'utf8')) : null;
  const pdfLink = pdf ? `<a class="btn sm pdfx" href="${MD.esc(pdf.url)}" target="_blank" rel="noopener" data-filename="${MD.esc(pdf.filename)}" title="Printed edition: ${pdf.pages} pages, ${pdf.mb} MB, built ${MD.esc(pdf.built)}">PDF</a>` : '';
  const page = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${MD.esc(plan.title)}</title>
<meta name="claude:search" content="${MD.esc(plan.search)}">
<style>${css}</style></head><body>
<header class="bar"><div class="brand">${MD.esc(plan.title)} <i>${MD.esc(plan.subtitle)}</i></div><button class="chapbtn" aria-haspopup="true"><span class="pcode">1</span><span class="ptitle"></span><span class="caret">▾</span></button><div class="menu chapmenu" id="chapmenu" hidden></div><div class="grow"></div>${pdfLink}<button class="btn sm benchbtn" aria-controls="benchpane">Bench</button></header>
<div id="work"><nav class="pane" id="contents" aria-label="Contents"></nav><main class="pane" id="doc"></main><aside class="pane" id="benchpane" aria-label="Bench"><div id="refs"></div><div class="bench" id="bench"></div></aside></div>
<script type="application/json" id="book">${json}</script>
<script>${fs.readFileSync(D('reader', 'renderer.js'), 'utf8')}</script>
<script>${fs.readFileSync(D('lib', 'ctk.bundle.js'), 'utf8').replace(/<\/script/gi, '<\\/script')}</script>
<script>${fs.readFileSync(D('reader', 'reader.js'), 'utf8')}</script>
${pdf ? `<script>${fs.readFileSync(D('exporter', 'export-button.js'), 'utf8')}</script>` : ''}
</body></html>`;
  fs.writeFileSync(D('dist', 'index.html'), page);
  return { bytes: page.length, chapters: book.chapters.length, sketches: Object.keys(book.sketches).length };
}
if (require.main === module) console.log(build()); else module.exports = { build, renderChapter };
