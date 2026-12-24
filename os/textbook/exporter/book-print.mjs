// Build this book's print document from dist/book.json (run build.js first):
//   node exporter/book-print.mjs            → dist/print/print.html, dist/print/manifest.json, dist/print/sk/*.png
// then  node exporter/pdf.mjs dist/print/print.html dist/print/manifest.json dist/print/book.pdf
//
// What changes on the way to paper:
//  - every chapter is in one document, so heading ids get the reader's own prefix (#ch2-2-1-…) and stay unique;
//  - "§2.1" and "Chapter 2" in running text become links to the section or chapter;
//  - a citation, which opens a source card on screen, links to the source's entry in the References at the back;
//  - a link into the bench becomes plain text, and under each Try it the sketch is drawn as that callout sets it,
//    rendered headless as harness/run.js does;
//  - a walkthrough shows every frame, one under the other.
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { printHtml, esc } from './print-html.mjs';

const shared = new URL('..', import.meta.url).pathname;
const root = process.env.BOOK_ROOT ? process.env.BOOK_ROOT.replace(/\/?$/, '/') : shared;   // another book may share this exporter
const require = createRequire(import.meta.url);
require(shared + 'harness/book-require.js');
const { createCanvas } = require('@napi-rs/canvas');
const plan = require(root + 'plan.js');
const book = JSON.parse(readFileSync(root + 'dist/book.json', 'utf8'));
const out = root + 'dist/print/';
rmSync(out + 'sk', { recursive: true, force: true });
mkdirSync(out + 'sk', { recursive: true });

const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const label = (c) => (c.n === 0 ? 'Preface' : `Chapter ${c.n}`);

// section numbers → ids, for "§2.1" links
const secId = new Map();
for (const c of book.chapters) for (const t of c.toc) { const m = t.text.match(/^([0-9P]+\.\d+)\s/); if (m) secId.set(m[1], `ch${c.n}-${t.id}`); }
const chapterNs = new Set(book.chapters.map((c) => String(c.n)));

// which chapters cite each source, for the References
const citedIn = {};
for (const c of book.chapters) for (const r of c.refs) (citedIn[r] ||= []).push(c.n);

/* ---------- a sketch, drawn as a link sets it ---------- */
let frames = 0;
function drawSketch(lab) {
  const q = new URLSearchParams(lab.replace(/^lab:sketch\?/, ''));
  const id = q.get('id'); q.delete('id');
  const mod = require(root + `sketches/${id}.js`), meta = mod.meta || {}, [W, H] = meta.size || [480, 320];
  const p = {};
  for (const [k, v] of Object.entries(meta.params || {})) p[k] = v && typeof v === 'object' && 'value' in v ? v.value : v;
  for (const [k, v] of q) p[k] = k === 'step' ? Number(v) : typeof p[k] === 'number' ? +v : typeof p[k] === 'boolean' ? v === 'true' : v;
  const cv = createCanvas(W * 2, H * 2), ctx = cv.getContext('2d'); ctx.scale(2, 2);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  const state = mod.setup ? mod.setup({ w: W, h: H, params: p }) : undefined;
  mod.draw(ctx, { w: W, h: H, t: 0, frame: 0, dt: 1 / 60, params: p, state, mouse: { x: W / 2, y: H / 2, down: false }, tl: {} });
  const file = `sk/${String(++frames).padStart(3, '0')}.png`;
  writeFileSync(out + file, cv.toBuffer('image/png'));
  return { file, title: meta.title || id, w: W, h: H };
}

/* ---------- "§2.1" and "Chapter 2" in running text become links ---------- */
const SKIP = new Set(['a', 'code', 'pre', 'svg', 'math', 'h1', 'h2', 'h3', 'button']);
function linkify(html) {
  const parts = html.split(/(<[^>]+>)/);
  const open = [];
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i];
    if (s.startsWith('<')) {
      const m = s.match(/^<(\/?)([a-zA-Z][\w-]*)/);
      if (m && SKIP.has(m[2].toLowerCase()) && !s.endsWith('/>')) m[1] ? open.pop() : open.push(m[2]);
      continue;
    }
    if (open.length || !s) continue;
    parts[i] = s
      .replace(/§([0-9P]+\.\d+)/g, (all, k) => (secId.has(k) ? `<a class="xref" href="#${secId.get(k)}">${all}</a>` : all))
      .replace(/\bChapter (\d+)\b/g, (all, n) => (chapterNs.has(n) ? `<a class="xref" href="#ch${n}">${all}</a>` : all));
  }
  return parts.join('');
}

/* ---------- one chapter's screen HTML, made ready for paper ---------- */
function forPaper(c) {
  const pre = `ch${c.n}-`;
  let h = c.html;
  h = h.replace(/<nav class="toc">[\s\S]*?<\/nav>/, '');
  // ids get the chapter's prefix, except inside figures, whose markers are referenced as url(#…)
  const svgs = [];
  h = h.replace(/<svg\b[\s\S]*?<\/svg>/g, (svg) => `\u0000${svgs.push(svg) - 1}\u0000`);
  h = h.replace(/ id="([^"]+)"/g, (_, id) => ` id="${pre}${id}"`).replace(/ href="#([^"]+)"/g, (_, id) => ` href="#${pre}${id}"`);
  h = h.replace(/\u0000(\d+)\u0000/g, (_, k) => svgs[+k]);
  // walkthroughs: every frame shown, no controls
  h = h.replace(/<span class="walk-dots">[\s\S]*?<\/span>/g, '').replace(/<div class="walk-frame" hidden>/g, '<div class="walk-frame">');
  // under each Try it, the sketches it opens
  h = h.replace(/<div class="callout try">([\s\S]*?)<\/div>/g, (all, inner) => {
    const labs = [...inner.matchAll(/data-lab="(lab:sketch\?[^"]+)"/g)].map((m) => unesc(m[1]));
    const figs = [...new Set(labs)].map((lab) => {
      const s = drawSketch(lab);
      return `<figure class="skframe"><img src="${s.file}" alt="${esc(s.title)}" style="max-width:${Math.min(100, (s.w / 6.5 / 96) * 100 * 1.25).toFixed(0)}%"><figcaption>${esc(s.title)}, as this Try it sets it, drawn when this edition was built. In the web edition it runs.</figcaption></figure>`;
    }).join('');
    return all + figs;
  });
  // links: into the bench → plain text; citations → the References; chapters → their page
  h = h.replace(/<a href="#[^"]*" class="lablink" data-lab="([^"]+)">([\s\S]*?)<\/a>/g, (all, lab, text) => {
    lab = unesc(lab);
    if (lab.startsWith('lab:sketch')) return `<span class="sk">${text}</span>`;
    if (lab.startsWith('lab:demo')) return `<a class="cite" href="#ref-${esc(new URLSearchParams(lab.slice(9)).get('id'))}">${text}</a>`;
    if (lab.startsWith('lab:book')) { const q = new URLSearchParams(lab.slice(9)); return `<a class="xref" href="#ch${esc(q.get('ch'))}${q.get('sec') ? '-' + esc(q.get('sec')) : ''}">${text}</a>`; }
    return text;
  });
  h = linkify(h);
  const part = book.parts.find((p) => p.id === c.part);
  const eyebrow = `<p class="eyebrow"><b>${esc(label(c))}</b>${c.n === 0 ? '' : ` · Part ${esc(c.part)} · ${esc(part.title)}`}</p>`;
  const sections = c.toc.map((t) => ({ id: pre + t.id, title: t.text, inContents: /^[0-9P]+\.\d+\s/.test(t.text) }));
  const title = (h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [, c.title])[1].replace(/<[^>]+>/g, '');
  return { id: `ch${c.n}`, n: c.n, title: unesc(title), html: eyebrow + h, sections };
}

/* ---------- the References: every source the chapters cite ---------- */
function references() {
  // by the first author's surname, then year; a source with no authors by its title
  const key = (r) => {
    if (!r.authors) return r.title.replace(/^(the|an?)\s+/i, '').toLowerCase();
    const name = r.authors.replace(/\([^)]*\)?/g, '').replace(/^the\s+/i, '').split(/,|\band\b/)[0].replace(/\bet al\.?/, '').trim();
    if (/\b(group|project|team|foundation|consortium|community|alliance|contributors|developers|ietf|w3c|inc|ltd)\b/i.test(name)) return `${name} ${r.year || ''}`.toLowerCase();
    const w = name.split(/\s+/);
    return `${w[w.length - 1]} ${w.slice(0, -1).join(' ')} ${r.year || ''}`.toLowerCase();
  };
  const ids = Object.keys(citedIn).filter((id) => book.refs[id]).sort((a, b) => key(book.refs[a]).localeCompare(key(book.refs[b])));
  const entries = ids.map((id) => {
    const r = book.refs[id];
    const who = [r.authors, r.year].filter(Boolean).map(esc).join(', ');
    const links = (r.links || []).filter(([u]) => /^https?:\/\//.test(u)).map(([u, l]) => `${esc(l)}: <a href="${esc(u)}">${esc(u)}</a>`).join(' · ');
    const ns = citedIn[id], link = (n, t) => `<a class="xref" href="#ch${n}">${t}</a>`;
    const chs = ns.filter((n) => n !== 0), inPreface = ns.includes(0);
    const cites = [inPreface ? link(0, 'the Preface') : '', chs.length ? `${chs.length > 1 ? 'Chapters' : 'Chapter'} ${chs.map((n) => link(n, n)).join(', ')}` : ''].filter(Boolean).join(' and ');
    return `<div class="ref" id="ref-${esc(id)}"><p><b>${esc(r.title)}</b>${who ? '. ' + who : ''}.</p>${r.about ? `<p class="about">${esc(r.about)}</p>` : ''}${links ? `<p class="links">${links}</p>` : ''}<p class="cited">Cited in ${cites}.</p></div>`;
  }).join('');
  return { id: 'references', title: 'References', head: 'References', count: ids.length,
    html: `<div class="doc refs"><h1>References</h1><p>Every source the chapters cite, with what the book uses it for and where it can be read. Each citation in the text links here.</p>${entries}</div>` };
}

const chapters = book.chapters.filter((c) => !c.index).map(forPaper);
// an index page, if the book has one: its links carry chapter prefixes already, and its counts open a search only on screen
const index = book.chapters.filter((c) => c.index && !c.screenOnly).map((c) => ({ id: 'index', title: c.title, head: c.title, html: `<div class="doc index">${(c.printHtml || c.html).replace(/ <a href="#" class="ixn"[\s\S]*?<\/a>/g, '').replace(/ id="(terms|functions)"/g, ' id="index-$1"')}</div>` }));
const front = chapters.filter((c) => c.n === 0).map((c) => ({ ...c, title: 'Preface', match: c.title, head: 'Preface' }));
const parts = book.parts.map((p) => ({ ...p, chapters: chapters.filter((c) => c.n !== 0 && book.chapters.find((x) => x.n === c.n).part === p.id) })).filter((p) => p.chapters.length);
const refs = references();
const built = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const css = readFileSync(shared + 'reader/kiln.css', 'utf8') + (existsSync(root + 'reader/print.css') ? readFileSync(root + 'reader/print.css', 'utf8') : '');
const { html, manifest } = printHtml({
  title: book.title, subtitle: book.subtitle.charAt(0).toUpperCase() + book.subtitle.slice(1), built, css, bodyClass: 'doc',
  note: 'This is the printed edition of a web book. The web edition runs every sketch on its bench; here each sketch is drawn as the text sets it, every listing is given in full, and each citation leads to the References at the back.',
  front, parts, back: [refs, ...index],
});
writeFileSync(out + 'print.html', html);
writeFileSync(out + 'manifest.json', JSON.stringify(manifest, null, 1));
console.log(`dist/print/print.html: ${chapters.length} chapters, ${manifest.items.length} headings, ${frames} sketch frames, ${refs.count} references, ${(html.length / 1048576).toFixed(1)} MB`);
