#!/usr/bin/env node
// harness/check.js — the chapter checker: the dialect rules (reader/renderer.js lint), lab: links, figure rules and
// size, and the term-order rule over the book in reading order. With --figs, every figure is rendered to a PNG.
//   node harness/check.js [chapters/NN-slug.md …] [--figs]     (no files: every chapter in plan.js, in order)
require('./book-require.js');
const fs = require('fs'), path = require('path');
const ROOT = process.env.BOOK_ROOT || path.resolve(__dirname, '..');   // another book may share this harness
const MD = require('../reader/renderer.js');
const katex = require('katex');
const plan = require(path.join(ROOT, 'plan.js'));
const REFS = require(path.join(ROOT, 'refs.js'));
const GLOSSARY = require(process.env.BOOK_ROOT ? path.join(ROOT, 'glossary.js') : './glossary.js');
const args = process.argv.slice(2), figs = args.includes('--figs');
const files = args.filter((a) => !a.startsWith('--'));
const order = plan.chapters.map((c) => ({ ...c, file: path.join(ROOT, 'chapters', c.slug + '.md') })).filter((c) => fs.existsSync(c.file));
const sketchIds = new Set();
for (const c of plan.chapters) { const d = path.join(ROOT, 'sketches', c.slug); if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) if (f.endsWith('.js')) sketchIds.add(`${c.slug}/${f.slice(0, -3)}`); }
let errors = 0, warns = 0;
const report = (file, ln, level, msg) => { if (level === 'error') errors++; else warns++; console.log(`${path.basename(file)}:${ln}: ${level}: ${msg}`); };

// paragraphs of prose, in order, with their line numbers: code, figures, headings and link targets removed
function paragraphs(md) {
  const out = []; const lines = md.split('\n'); let para = [], start = 0, fence = false;
  const flush = () => { if (para.length) out.push({ ln: start, text: para.join(' ') }); para = []; };
  lines.forEach((L, i) => {
    if (/^```/.test(L)) { flush(); fence = !fence; return; }
    if (fence) return;
    if (/^#{1,4}\s/.test(L) || /^<!--/.test(L) || /^\s*\|?\s*:?-{2,}/.test(L)) { flush(); return; }
    if (/^\s*$/.test(L)) { flush(); return; }
    if (!para.length) start = i + 1;
    para.push(L.replace(/^>\s?/, '').replace(/\]\([^)]*\)/g, ']').replace(/`[^`]*`/g, ' '));
  });
  flush(); return out;
}
const boldSpans = (t) => [...t.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
const POINTER = /^[\s,]{0,3}\((?:§|Section |Chapter |Preface|defined below)[^)]*\)/;

function checkFile(c, defined) {
  const md = fs.readFileSync(c.file, 'utf8');
  const n = c.n === 0 ? 'P' : String(c.n);
  const res = MD.lint(md, { katex, demos: new Set(Object.keys(REFS)), sketches: sketchIds, chapter: n });
  for (const x of res.issues) report(c.file, x.ln, x.level, x.msg);
  // figure size cap and caption numbering
  const re = /```svg\n([\s\S]*?)\n```/g; let m, k = 0;
  while ((m = re.exec(md))) { k++; if (m[1].length > 60000) report(c.file, md.slice(0, m.index).split('\n').length, 'error', `figure ${k} is ${m[1].length} bytes, over the 60 KB cap`); }
  for (const mm of md.matchAll(/^<!--\s*fig:([\w/-]+)\s*-->$/gm)) { const after = md.slice(mm.index + mm[0].length).replace(/^\s*/, ''); if (!after.startsWith('```svg\n<svg')) report(c.file, md.slice(0, mm.index).split('\n').length, 'error', `figure marker ${mm[1]} has no pasted svg (run harness/figs.js)`); }
  // lab:sketch parameters exist in the sketch's meta and are in range
  for (const mm of md.matchAll(/lab:sketch\?id=([\w/-]+)((?:&[\w]+=[^)&\s]*)*)/g)) {
    if (!sketchIds.has(mm[1])) continue;
    const meta = require(path.join(ROOT, 'sketches', mm[1] + '.js')).meta || {}, ps = meta.params || {};
    for (const kv of mm[2].split('&').filter(Boolean)) {
      const [k2, v] = kv.split('=').map(decodeURIComponent); const spec = ps[k2];
      if (!spec) report(c.file, md.slice(0, mm.index).split('\n').length, 'error', `lab:sketch ${mm[1]} has no parameter "${k2}"`);
      else if (spec.options && !spec.options.map(String).includes(v)) report(c.file, md.slice(0, mm.index).split('\n').length, 'error', `parameter ${k2}=${v} is not one of ${spec.options.join(', ')}`);
      else if (typeof spec.value === 'number' && (+v < (spec.min ?? -Infinity) || +v > (spec.max ?? Infinity))) report(c.file, md.slice(0, mm.index).split('\n').length, 'error', `parameter ${k2}=${v} is outside ${spec.min}..${spec.max}`);
    }
  }
  // term order: no paragraph before a term's bold definition may use it; the chapter's lead paragraph is skipped
  const paras = paragraphs(md).slice(1);
  for (const [term, spell, opts = {}] of GLOSSARY) {
    const use = new RegExp(`\\b(?:${spell})\\b`, opts.cs ? 'g' : 'gi'), whole = new RegExp(`^(?:${spell})$`, opts.cs ? '' : 'i');
    if (defined.has(term)) continue;
    if (opts.preface && c.n === 0) continue;
    const d = paras.findIndex((p) => boldSpans(p.text).some((s) => whole.test(s.trim())));
    const lim = d < 0 ? paras.length : d;
    let hit = false;
    for (let i = 0; i < lim && !hit; i++) for (const mm of paras[i].text.matchAll(use)) {
      if (POINTER.test(paras[i].text.slice(mm.index + mm[0].length))) continue;
      if (opts.chapter !== undefined && String(opts.chapter) !== String(c.n)) { /* defined elsewhere: checked when its chapter is read */ }
      report(c.file, paras[i].ln, 'error', `"${mm[0]}" is used before "${term}" is defined in bold`); hit = true; break;
    }
    if (d >= 0) defined.set(term, c.n);
  }
  // references: every lab:demo id is a known source (also checked by MD.lint)
  if (figs) renderFigs(c, md);
  console.log(`${path.basename(c.file)}: ${md.length} chars, ${res.figs} figures, ${(md.match(/lab:sketch\?/g) || []).length} sketch links, ${new Set([...md.matchAll(/lab:demo\?id=([\w.-]+)/g)].map((x) => x[1])).size} sources`);
}

function renderFigs(c, md) {
  const { Resvg } = require('@resvg/resvg-js');
  const out = path.join(__dirname, '_figs'); fs.mkdirSync(out, { recursive: true });
  const style = `<style>text{fill:#1a1a1a;font-family:Arial,Helvetica,sans-serif}.ink{stroke:#1a1a1a}.mut{stroke:#737373}text.mut{fill:#737373;stroke:none}.acc{stroke:#e2001a}text.acc{fill:#e2001a;stroke:none}.hair{stroke:#d6d6d6}.f-ink{fill:#1a1a1a}.f-mut{fill:#737373}.f-acc{fill:#e2001a}.f-fill{fill:#f6f6f6}.f-fill2{fill:#e6e6e6}.f-paper{fill:#ffffff}.f-sel{fill:rgba(226,0,26,0.10)}.dash{stroke-dasharray:4 3}.dot{stroke-dasharray:1 3}.lbl{font-size:10px;letter-spacing:.06em;text-transform:uppercase}.it{font-style:italic}.b{font-weight:700}text.ink{stroke:none}</style>`;
  const re = /```svg\n([\s\S]*?)\n```/g; let m, k = 0;
  while ((m = re.exec(md))) {
    k++;
    let s = m[1].replace(/^<svg([^>]*)>/, (all, a) => `<svg xmlns="http://www.w3.org/2000/svg"${a.replace(/xmlns="[^"]*"/, '')}><rect width="100%" height="100%" fill="#ffffff"/>${style}`);
    s = s.replace(/<text([^>]*?)class="([^"]*)"/g, (all, a, cls) => all);
    try { const png = new Resvg(s, { fitTo: { mode: 'width', value: 1360 }, font: { loadSystemFonts: true, defaultFontFamily: 'Arial' } }).render().asPng(); fs.writeFileSync(path.join(out, `${c.slug}-${k}.png`), png); }
    catch (e) { report(c.file, 1, 'error', `figure ${k} does not render: ${e.message}`); }
  }
  for (const mm of md.matchAll(/^<!--\s*walk:([\w/-]+)\s*-->$/gm)) {
    const w = require(path.join(ROOT, 'figs', mm[1] + '.js'))();
    w.frames.forEach((f, i) => { const s = f.svg.replace(/^<svg([^>]*)>/, (all, a) => `<svg xmlns="http://www.w3.org/2000/svg"${a}><rect width="100%" height="100%" fill="#ffffff"/>${style}`); fs.writeFileSync(path.join(out, `${c.slug}-walk-${mm[1].split('/').pop()}-${i + 1}.png`), new Resvg(s, { fitTo: { mode: 'width', value: 1360 }, font: { loadSystemFonts: true } }).render().asPng()); });
  }
}

const defined = new Map();
for (const c of order) {
  const want = !files.length || files.some((f) => path.resolve(f) === c.file);
  if (want) checkFile(c, defined);
  else { // still record the definitions of earlier chapters, so that the order rule sees the book in sequence
    const md = fs.readFileSync(c.file, 'utf8'), paras = paragraphs(md).slice(1);
    for (const [term, spell, opts = {}] of GLOSSARY) { const whole = new RegExp(`^(?:${spell})$`, opts.cs ? '' : 'i'); if (!defined.has(term) && paras.some((p) => boldSpans(p.text).some((s) => whole.test(s.trim())))) defined.set(term, c.n); }
  }
}
for (const [term] of GLOSSARY) if (!defined.has(term) && !files.length) report('glossary.js', 1, 'warn', `"${term}" is never defined in bold`);
console.log(`${errors} errors, ${warns} warnings`);
process.exit(errors ? 1 : 0);
