// Build the print document: a title page, a contents list with placeholder page numbers, then every chapter in
// order, each with the HTML it has on screen. The manifest lists the headings that pdf.mjs and stamp.py need, in
// document order: where each chapter and section starts, and the text of each running head.
import { PRINT_CSS } from './print-css.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** One <span class="ln"> per line of every <pre>. A syntax highlighter's spans that cross a line end are closed at
 *  the end of the line and opened again on the next, so each line is a well-formed block. */
export function lineify(html) {
  return html.replace(/(<pre\b[^>]*>(?:<code[^>]*>)?)([\s\S]*?)((?:<\/code>)?<\/pre>)/g, (_m, open, body, close) => {
    const stack = [];
    const lines = body.replace(/\n$/, '').split('\n').map((line) => {
      const reopened = stack.join('');
      for (const t of line.matchAll(/<(\/?)span\b[^>]*>/g)) t[1] ? stack.pop() : stack.push(t[0]);
      return `<span class="ln">${reopened}${line === '' && !reopened ? ' ' : line}${'</span>'.repeat(stack.length)}</span>`;
    });
    return open + lines.join('') + close;
  });
}

/**
 * book = { title, subtitle, built, css, bodyClass?, chapters: [{ id, n, title, html, sections: [{ id, num, title }] }] }
 * Each chapter's html must contain an <h1> with its title and an element with each section's id on an <h2>.
 * Returns { html, manifest }.
 */
export function printHtml(book) {
  const items = [{ id: 'contents', kind: 'contents', title: 'Contents', head: 'Contents' }];
  const pg = (id) => `<span class="pg" data-pg="${id}">000</span>`;   // three digits wide: filling it in moves nothing
  const row = (cls, n, title, id) =>
    `<a class="row ${cls}" href="#${id}"><span class="n">${n}</span><span>${esc(title)}</span><span class="dots"></span>${pg(id)}</a>`;
  let contents = '', body = '';
  for (const c of book.chapters) {
    items.push({ id: c.id, kind: 'chapter', title: `${c.n}. ${c.title}`, match: c.title, head: `${c.n} · ${c.title}` });
    contents += row('ch', c.n, c.title, c.id);
    for (const s of c.sections) {
      items.push({ id: s.id, kind: 'section', title: `${s.num} ${s.title}`, match: `${s.num} ${s.title}`, parent: c.id });
      contents += row('sec', s.num, s.title, s.id);
    }
    body += `<article class="chapter" id="${c.id}">${c.html}</article>\n`;
  }
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(book.title)}</title>
<style>${book.css}${PRINT_CSS}</style></head>
<body${book.bodyClass ? ` class="${esc(book.bodyClass)}"` : ''}>
<section class="titlepage"><div class="rule"></div><h1>${esc(book.title)}</h1><p class="sub">${esc(book.subtitle)}</p>
<p class="foot">Printed edition, built ${esc(book.built)}.</p></section>
<section class="contents" id="contents"><h1>Contents</h1>${contents}</section>
${body}
</body></html>`;
  return { html: lineify(html), manifest: { title: book.title, subtitle: book.subtitle, built: book.built, items } };
}
