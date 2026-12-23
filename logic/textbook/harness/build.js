#!/usr/bin/env node
// build.js: chapters/*.md + lib + sketches -> OUT (default dist/), the page and its files; OUT.print.json for the PDF, OUT.terms.json for the digest.
// CH=1,2,12 builds only these chapters. OUT=build/12 writes elsewhere, so that several authors can build at once.
const fs = require('fs'), path = require('path'), vm = require('vm'), R = path.join(__dirname, '..'), rd = (f) => fs.readFileSync(path.join(R, f), 'utf8');
global.L = require('../lib/logic.js'); global.V = require('../lib/viz.js'); global.Book = require('../lib/book.js');
const MD = require('./kiln-md.js'), plan = require('../plan.js'), esc = MD.esc;
const { hlProlog } = require('../app/hl.js');
const only = process.env.CH ? process.env.CH.split(',').map(Number) : null, pad = (n) => String(n).padStart(2, '0'), has = (f) => fs.existsSync(path.join(R, f));
const ready = plan.chapters.filter((c) => has(`chapters/${c.n}.md`) && (only ? only.includes(c.n) : !(plan.hold || []).includes(c.n))), isReady = (n) => ready.some((c) => c.n === +n);
const libs = ready.map((c) => `lib/${pad(c.n)}.js`).filter(has);
const load = (f) => vm.runInThisContext(`(function(){${rd(f)}\n})`, { filename: f })();
for (const f of libs) load(f);
for (const c of ready) load(`sketches/${pad(c.n)}.js`);
const PAPER = [];
const figs = Object.assign({}, ...ready.map((c) => require(`../figs/${pad(c.n)}.js`)));
const errors = [], warn = [], err = (m) => errors.push(m);

/* listings come from the library itself: the region between //@region name and //@end, without its instrumentation */
const listing = (file, name) => {
  const m = rd(file).match(new RegExp(`//@region ${name}\\n([\\s\\S]*?)//@end`)); if (!m) { err(`no region ${name} in ${file}`); return ''; }
  let s = m[1]; const cut = s.indexOf('  //@cut'); if (cut >= 0) s = s.slice(0, cut).trimEnd() + '\n}\n' + s.slice(s.indexOf('\n}\n', cut) + 3);
  const out = s.split('\n').filter((l) => !/\/\/#\s*$/.test(l)).map((l) => l.length > 84 ? l.replace(/\s{2,}\/\//, '  //') : l); for (const l of out) if (l.length > 100) warn.push(`${name}: a listing line has ${l.length} characters`);
  return out.join('\n').trimEnd();
};
const codeNames = [], terms = [], figNums = {};
const secId = (t) => 's-' + t.replace(/\./g, '-');

function chapter(c) {
  let md = rd(`chapters/${c.n}.md`), blocks = [], sec = `${c.n}`; const hold = (h) => `\n\n@@${blocks.push(h) - 1}@@\n\n`;
  const md0 = MD.makeRenderer({ lab: (href, text) => {
    const m = href.match(/^lab:(\w+)\?(.*)$/), q = Object.fromEntries(new URLSearchParams(m[2])), id = q.id; delete q.id;
    if (m[1] === 'sketch') { if (!Book.sketches[id]) err(`${c.n}: no sketch ${id}`); else for (const k of Object.keys(q)) if (k !== 'k' && !(k in (Book.sketches[id].params || {}))) err(`${c.n}: ${id} has no parameter ${k}`); return `<a href="#ix-${id.replace('/', '-')}" class="lablink" data-sketch="${id}" data-over="${esc(JSON.stringify(q))}">${text}</a>`; }
    if (m[1] === 'play') return `<a href="#" class="lablink" data-play="${id}" data-over="${esc(JSON.stringify(q))}">${text}</a>`;
    if (m[1] === 'book') return isReady(q.ch) ? `<a href="#ch${q.ch}">${text}</a>` : text;
    err(`${c.n}: unknown lab verb ${m[1]}`); return text;
  } });
  const inl = (s) => md0.inline(s);
  // fenced code first, so that directives inside listings stay text
  md = md.replace(/^```(\w*)\n([\s\S]*?)^```$/gm, (_, lang, body) => hold(`<pre class="src${lang === 'text' ? ' out' : ''}">${lang === 'prolog' ? hlProlog(body.trimEnd()) : lang === 'js' ? MD.highlight(body.trimEnd()) : esc(body.trimEnd())}</pre>`));
  md = md.replace(/^<!-- (\w+):(\S+)(.*?) -->\n+(?:(\*\*(?:Figure|Interactive) [\d.]+\*\*[\s\S]*?)\n\n)?/gm, (_, kind, arg, rest, cap) => {
    const over = Object.fromEntries([...rest.matchAll(/(\w+)=("[^"]*"|\S+)/g)].map((m) => [m[1], m[2].replace(/^"|"$/g, '')]));
    if (cap) { const num = cap.match(/(Figure|Interactive) (\d+)\.(\d+)/), key = num[1] + num[2]; figNums[key] = (figNums[key] || 0) + 1; if (+num[3] !== figNums[key]) err(`${c.n}: ${num[0]} is out of order; expected ${figNums[key]}`); }
    const caption = cap ? `<figcaption>${inl(cap.replace(/\n/g, ' '))}</figcaption>` : '', label = cap ? cap.replace(/[*`]/g, '').replace(/\s+/g, ' ') : arg;
    const draw = (s) => { for (const m of s.matchAll(/class="([^"]+)"/g)) for (const k of m[1].split(/\s+/)) if (!OK.has(k)) err(`${arg}: class ${k} is not in the figure vocabulary`); if (/="[^"]*(NaN|undefined)/.test(s)) err(`${arg}: NaN or undefined in the drawing`); if (s.length > 60000) err(`${arg}: figure over 60 KB`); return md0.sanitizeSvg(s).replace('class="figsvg"', `class="figsvg" role="img" aria-label="${esc(label.slice(0, 180))}"`); };
    if (kind === 'fig') { if (!figs[arg]) { err(`${c.n}: no figure ${arg}`); return ''; } if (!cap) err(`${arg}: figure without caption`); return hold(`<figure class="fig"><div class="figscroll">${draw(figs[arg]())}</div>${caption}</figure>`); }
    if (kind === 'sketch') {
      const d = Book.sketches[arg]; if (!d) { err(`${c.n}: no sketch ${arg}`); return ''; } if (!cap) err(`${arg}: interactive without caption`);
      const f = Book.frame(d, over); if (d.paper) { const g = Book.frame(d, { ...over, ...d.paper }); PAPER.push([draw(f.svg), draw(g.svg)], [mini(f.say), mini(g.say)]); } return hold(`<figure class="fig ix" id="ix-${arg.replace('/', '-')}" data-sketch="${arg}" data-over="${esc(JSON.stringify(over))}"><div class="ix-h"><span class="kind">${esc(d.kind)}</span><b>${esc(d.title)}</b><span class="sp"></span></div><p class="ix-about">${esc(d.about)}</p><div class="ix-stage">${draw(f.svg)}</div><p class="ix-say">${mini(f.say)}</p>${caption}</figure>`);
    }
    if (kind === 'code') { const [file, name] = arg.split('#'), src = listing(file, name), id = `code-${name}`; for (const m of src.matchAll(/^(?:function|class|const) (\w+)|^  (\w+)\([^)]*\) \{/gm)) codeNames.push({ t: m[1] || m[2], ch: c.n, a: id }); return hold(`<pre class="src" id="${id}">${MD.highlight(src)}</pre>`); }
    if (kind === 'out') { if (!figs[arg]) { err(`${c.n}: no output ${arg}`); return ''; } return hold(`<pre class="src out">${esc(figs[arg]())}</pre>`); }
    if (kind === 'play') return hold(`<div class="playcard"><b>${esc(over.title)}</b><p>${esc(over.text)}</p><button class="btn primary" data-play="${arg}" data-over="${esc(JSON.stringify(over.ex ? { ex: over.ex } : {}))}">Open the playground</button></div>`);
    err(`${c.n}: unknown directive ${kind}`); return '';
  });
  // self-checks and hidden answers live in callouts
  md = md.replace(/(?:^>.*\n?)+/gm, (q) => {
    const t = q.replace(/^> ?/gm, '');
    if (/^\*\*Check/.test(t)) { const [head, ...o] = t.split(/^- (?=\([ x]\))/m); return hold(`<div class="check"><p>${inl(head.trim().replace(/\n/g, ' '))}</p><div class="opts">${o.map((l) => { const m = l.trim().replace(/\n/g, ' ').match(/^\(([ x])\) (.*?) \|\| (.*)$/); if (!m) { err(`${c.n}: malformed option ${l}`); return ''; } return `<button class="opt" data-ok="${m[1] === 'x' ? 1 : 0}" data-fb="${esc(inl(m[3]))}">${inl(m[2])}</button>`; }).join('')}</div><p class="fb" aria-live="polite"></p></div>`); }
    const a = t.split(/^:: /m); if (a.length > 1) return hold(`<div class="callout exercise">${md0.render(a[0]).html}<details class="answer"><summary>Answer</summary>${md0.render(a[1]).html}</details></div>`);
    return q;
  });
  let { html } = md0.render(md, { toc: false });
  html = html.replace(/<p>@@(\d+)@@<\/p>|@@(\d+)@@/g, (_, a, b) => blocks[+(a ?? b)]).replace(/@@(\d+)@@/g, (_, a) => blocks[+a]);
  // headings, definitions, cross-references
  const secs = [];
  html = html.replace(/<h2 id="[^"]*">([\s\S]*?)<\/h2>/g, (_, t) => { const m = t.match(/^(\d+\.\d+) (.*)$/), id = m ? secId(m[1]) : `s-${c.n}-${t.toLowerCase().split(' ')[0]}`; secs.push({ id, num: m ? m[1] : '', title: m ? m[2] : t.replace(/<[^>]+>/g, '') }); return `<h2 id="${id}">${t}</h2>`; });
  let cur = ''; html = html.replace(/<h2 id="([^"]+)">|<p>[\s\S]*?<\/p>|<li>[\s\S]*?<\/li>/g, (b, h) => { if (h) { cur = h; return b; } if (/^<p><b>(Figure|Interactive|Check|Exercise|Try|Careful|Why)/.test(b)) return b; return b.replace(/<b>([^<]+)<\/b>/g, (_, t) => { const id = 'ix-' + t.toLowerCase().replace(/[^a-z0-9]+/g, '-'), first = !terms.some((x) => x.t === t.toLowerCase()); if (!first) { warn.push(`${c.n}: "${t}" is bold a second time`); return `<b>${t}</b>`; } terms.push({ t: t.toLowerCase(), ch: c.n, sec: cur, a: id }); return `<dfn id="${id}" class="ixt">${t}</dfn>`; }); });
  html = html.replace(/§(\d+)\.(\d+)/g, (m, a, b) => isReady(a) ? `<a class="xref" href="#s-${a}-${b}">${m}</a>` : m);
  const [, title] = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/); html = html.replace(/<h1[^>]*>/, '<h1>');
  const toc = `<nav class="toc">${secs.map((s) => `<a href="#${s.id}">${s.num} ${s.title}</a>`).join('')}</nav>`;
  html = html.replace(/(<\/h1>\s*<p>[\s\S]*?<\/p>)/, `$1\n${toc}`);
  return { ...c, title, secs, html };
}
const OK = new Set([...MD.SVG_CLASSES, 'mono']);
const mini = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const chapters = ready.map(chapter);
for (const ch of chapters) for (const m of ch.html.matchAll(/href="#(s-[\d-]+)"/g)) if (!chapters.some((k) => k.secs.some((s) => s.id === m[1]))) err(`${ch.n}: link to missing section ${m[1]}`);

/* the order of ideas: no term is used before the paragraph that defines it, unless the use points ahead with a chapter or section number */
{ const flat = chapters.map((c) => c.html.replace(/<nav class="toc">[\s\S]*?<\/nav>|<svg[\s\S]*?<\/svg>|<pre[\s\S]*?<\/pre>|<h[12][\s\S]*?<\/h[12]>|<code>[\s\S]*?<\/code>|<p class="ix-(?:about|say)">[\s\S]*?<\/p>|<span class="kind">[^<]*<\/span>/g, (m) => ' '.repeat(m.length))).join('\n');
  for (const t of terms) { const at = flat.indexOf(`id="${t.a}"`), re = new RegExp(`\\b${t.t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/s$/, '')}(?:s|es)?\\b`, 'i'); const text = flat.slice(0, at).replace(/<[^>]*>/g, (m) => ' '.repeat(m.length)), m = re.exec(text); if (m) warn.push(`"${t.t}" is used before §${t.sec.slice(2).replace('-', '.')} defines it: …${text.slice(Math.max(0, m.index - 50), m.index + 40).replace(/\s+/g, ' ')}…`); } }

if (errors.length) { console.error('BUILD FAILED\n' + errors.map((e) => '  ' + e).join('\n')); process.exit(1); }
const data = { title: plan.title, chapters: chapters.map(({ n, title, secs, about }) => ({ n, title, about, secs })), plan: plan.chapters.map(({ n, title, part }) => ({ n, title, part })), parts: plan.parts, index: terms, code: codeNames, pdf: process.env.PDF_ASSET || null };
const OUT = process.env.OUT || 'dist', out = path.resolve(R, OUT); fs.rmSync(out, { recursive: true, force: true }); for (const d of ['lib', 'sketches', 'playgrounds', 'app']) fs.mkdirSync(path.join(out, d), { recursive: true });
const cp = (f, to = f) => fs.copyFileSync(path.join(R, f), path.join(out, to));
const scoped = (f) => fs.writeFileSync(path.join(out, f), `(() => {\n${rd(f)}\n})();\n`);                  // each chapter's file gets a scope of its own, so equal names cannot collide
['lib/logic.js', 'lib/viz.js', 'lib/book.js', 'app/hl.js', 'app/app.js', 'app/search.js', 'app/kiln.css', 'app/book.css'].forEach((f) => cp(f));
[...libs, ...ready.map((c) => `sketches/${pad(c.n)}.js`), ...ready.map((c) => `playgrounds/${pad(c.n)}.js`)].forEach(scoped);
const icon = (d) => `<svg class="ic" viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
fs.writeFileSync(path.join(out, 'index.html'), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(plan.title)}</title>
<meta name="claude:search" content="${esc(plan.search)}">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="icon" href="data:,"><link rel="stylesheet" href="app/kiln.css"><link rel="stylesheet" href="app/book.css">
</head><body>
<header class="bar" id="bar"><div class="brand">${esc(plan.title)}</div>
<button class="chapbtn narrow" id="chapbtn" aria-haspopup="true"><span class="ptitle">Contents</span><span class="caret">▾</span></button><span class="sp"></span>
<button class="ibtn" data-go="#search" aria-label="Search the book" title="Search (/)">${icon('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 L14.5 14.5"/>')}</button>
<button class="btn hide-s" data-go="#index">Index</button>
<a class="btn hide-s pdfx" id="pdf" target="_blank" rel="noopener" data-filename="${esc(plan.title)}.pdf" hidden>PDF</a>
<button class="btn" id="benchbtn">Playground</button></header>
<div class="menu" id="menu" hidden></div>
<div id="work" class="nobench"><nav id="rail" aria-label="Contents"></nav>
<main id="main" tabindex="-1">
${chapters.map((c, i) => `<article class="doc" id="ch${c.n}" data-ch="${c.n}"${i ? ' hidden' : ''}><p class="eyebrow"><b>Chapter ${c.n}</b> · Part ${plan.parts[c.part][0]} · ${esc(plan.parts[c.part][1])}</p>
${c.html}
<div class="pager">${i ? `<button data-go="#ch${chapters[i - 1].n}"><small>Chapter ${chapters[i - 1].n}</small>${chapters[i - 1].title}</button>` : ''}${chapters[i + 1] ? `<button class="next" data-go="#ch${chapters[i + 1].n}"><small>Chapter ${chapters[i + 1].n}</small>${chapters[i + 1].title}</button>` : ''}</div></article>`).join('\n')}
<div id="view" hidden></div></main>
<aside id="bench" aria-label="Playground"></aside></div>
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
${['lib/logic.js', 'lib/viz.js', 'lib/book.js', 'app/hl.js'].map((f) => `<script src="${f}"></script>`).join('\n')}
<script>window.L = window.Logic; window.V = window.Viz;</script>
${libs.map((f) => `<script src="${f}"></script>`).join('\n')}
${ready.map((c) => `<script src="sketches/${pad(c.n)}.js"></script>`).join('\n')}
<script src="app/search.js"></script>
${ready.map((c) => `<script src="playgrounds/${pad(c.n)}.js"></script>`).join('\n')}
<script src="app/app.js"></script>
</body></html>`);
// a sketch can name the state that paper shows (d.paper), when the web edition starts with something hidden
const onPaper = chapters.map((c) => ({ ...c, html: PAPER.reduce((h, [a, b]) => h.split(a).join(b), c.html) }));
fs.writeFileSync(out + '.terms.json', JSON.stringify({ terms, codeNames }));
fs.writeFileSync(out + '.print.json', JSON.stringify({ title: plan.title, chapters: onPaper }));
const txt = (h) => h.replace(/<svg[\s\S]*?<\/svg>|<pre[\s\S]*?<\/pre>/g, '').replace(/<[^>]+>/g, '');
console.log(chapters.map((c) => `ch${c.n}: ${txt(c.html).length} chars of prose, ${(c.html.match(/data-sketch="[^"]+" data-over="[^"]*"><div/g) || []).length} interactives, ${(c.html.match(/class="fig"/g) || []).length} figures, ${(c.html.match(/class="check"/g) || []).length} checks, ${(c.html.match(/callout exercise/g) || []).length} exercises`).join('\n'), `\n${terms.length} terms, ${codeNames.length} code names`, warn.length ? '\nwarnings:\n  ' + warn.join('\n  ') : '');
