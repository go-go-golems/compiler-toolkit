// makepdf.mjs: harness/print.json -> out/print.html + out/manifest.json, then exporter/pdf.mjs renders the book.
// On paper an interactive is a still of its starting state, options get letters, and all answers move to the chapter's end.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { printHtml } from './exporter/print-html.mjs';
const R = new URL('..', import.meta.url).pathname, P = JSON.parse(readFileSync(R + 'dist.print.json', 'utf8'));
const css = readFileSync(R + 'dist/app/kiln.css', 'utf8') + readFileSync(R + 'dist/app/book.css', 'utf8');
const PAPER = `
html, body { display: block !important; height: auto !important; min-height: 0 !important; overflow: visible !important; }
body { font-size: 10pt; line-height: 1.5; } .chapter > h1 { font-size: 25pt; line-height: 1.1; margin: 0 0 14pt; border-bottom: 1px solid #111; padding-bottom: 8pt; }
.doc p.chno { font: 700 9pt/1 Arial, "Liberation Sans", sans-serif !important; letter-spacing: .08em; text-transform: uppercase; color: #d1001a !important; margin: 0 0 8pt; } .doc h1 { font-size: 25pt; line-height: 1.1; margin: 0 0 12pt; } .doc .callout, .doc .check, .doc .playcard, .doc ul, .doc ol, .doc table { max-width: none !important; } .doc table { width: 100%; }
.doc h2 { font-size: 13pt; margin: 20pt 0 6pt; padding-top: 6pt; } .doc p, .doc li { max-width: none; font-size: 9.8pt; line-height: 1.5; }
.doc { max-width: none; padding: 0; margin: 0; overflow: visible; } pre { font-size: 7.7pt !important; line-height: 1.5 !important; max-width: none !important; }
figure.fig { max-width: none !important; margin: 12pt 0 !important; } figure.ix { border: 1px solid #999; } .ix-h .sp, .ix-c, .ix-tl { display: none !important; } .figsvg { display: block; margin: 0 auto; min-width: 0 !important; width: 100%; }
.figscroll, .ix-stage, .scroll { overflow: visible !important; } figcaption, .ix-about, .ix-say { max-width: none !important; font-size: 8.8pt !important; } table { font-size: 8.8pt !important; } table code { font-size: 8pt; } .opts { list-style: upper-alpha; margin: 4pt 0 4pt 18pt; padding: 0; } .opts li { margin: 2pt 0; padding: 0; }
.answers h3 { font-size: 11pt; margin: 14pt 0 4pt; } .answers p { font-size: 9pt; margin: 0 0 5pt; } .check, .callout, .playcard { break-inside: avoid; } a { color: inherit; text-decoration-color: #999; } .contents h1 { font-size: 25pt; } .contents .row { font-size: 9.6pt; padding: 1pt 0 !important; line-height: 1.35; } .contents .row.sec { font-size: 8.4pt !important; }
.contents a.row { text-decoration: none; } .paper { font-size: 8pt; color: #575757; }`;
const LET = 'ABCD', about = [], plain = (t) => t.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const chapters = P.chapters.map((c) => {
  let h = c.html.replace(/<nav class="toc">[\s\S]*?<\/nav>/, ''), answers = '';
  h = h.replace(/<div class="check"><p><b>(Check [\d.]+?)\.<\/b>([\s\S]*?)<\/p><div class="opts">([\s\S]*?)<\/div><p class="fb"[^>]*><\/p><\/div>/g, (_, name, q, opts) => {
    const all = [...opts.matchAll(/<button class="opt" data-ok="(\d)" data-fb="([^"]*)">([\s\S]*?)<\/button>/g)], md = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;(?=lt;|gt;|amp;|quot;|#39;)/g, '&');
    answers += `<p><b>${name}.</b> ${all.map((o, i) => `<b>${LET[i]}</b>${o[1] === '1' ? ' is right' : ' is not'}. ${md(o[2])}`).join(' ')}</p>`;
    return `<div class="check"><p><b>${name}.</b>${q}</p><ol class="opts" type="A">${all.map((o) => `<li>${o[3]}</li>`).join('')}</ol></div>`;
  });
  h = h.replace(/<p><b>(Exercise [\d.]+?)\.<\/b>([\s\S]*?)<details class="answer"><summary>[^<]*<\/summary>([\s\S]*?)<\/details>/g, (_, name, q, a) => { answers += a.replace(/<p>/, `<p><b>${name}.</b> `); return `<p><b>${name}.</b>${q}`; });
  if (/class="answer"|data-ok/.test(h)) throw new Error(`chapter ${c.n}: an answer was left in place`);
  h = `<p class="chno">Chapter ${c.n}</p>${h}<section class="answers"><h3>Answers</h3>${answers}</section>`.replace(/<a href="#" class="lablink"[^>]*>([\s\S]*?)<\/a>/g, '$1');
  about.push(answers.length);
  return { id: 'ch' + c.n, n: c.n, title: c.title, html: `<div class="doc">${h}</div>`, sections: c.secs.map((s) => ({ id: s.id, num: s.num || '', title: plain(s.title) })) };
});
const built = process.env.BUILT || new Date().toISOString().slice(0, 10);
let { html, manifest } = printHtml({ title: P.title, subtitle: `Prolog and Datalog from the ground up. Chapters 1 to ${chapters.length}`, built, css: css + PAPER, chapters });
html = html.replace(/(<p class="foot">)/, '$1Figures marked as interactive can be operated in the web edition, which also has the playgrounds. ');
for (const m of manifest.items) { m.title = m.title.trim(); if (m.match) m.match = m.match.trim(); }
writeFileSync(R + 'out/print.html', html); writeFileSync(R + 'out/manifest.json', JSON.stringify(manifest, null, 1));
console.log(execFileSync('node', [R + 'harness/exporter/pdf.mjs', R + 'out/print.html', R + 'out/manifest.json', R + 'out/book.pdf'], { encoding: 'utf8' }).trim());
