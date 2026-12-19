// Build the print document: a title page, a contents list with placeholder page numbers, the front matter, each part
// with its own page and its chapters, then the back matter. The manifest lists the headings that pdf.mjs and stamp.py
// need, in document order: where each item starts, its outline parent, and the text of each running head.
// Adapted from the exporter in "PDF exporter for a web book" for a book with parts, front and back matter.
import { PRINT_CSS } from './print-css.mjs';

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** One <span class="ln"> per line of every <pre>. A highlighter's spans that cross a line end are closed at the end
 *  of the line and opened again on the next, so each line is a well-formed block. */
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
 * book = { title, subtitle, built, css, bodyClass?, note?,
 *          front: [{ id, title, match, head, html, sections }],
 *          parts: [{ id, title, chapters: [{ id, n, title, html, sections }] }],
 *          back:  [{ id, title, head, html }] }
 * sections: [{ id, title, inContents }]; a section's title is its heading's text (e.g. "2.1 Why …").
 * Each chapter's html must contain an <h1> with its title and an element with each section's id on an <h2>.
 * Returns { html, manifest }.
 */
export function printHtml(book) {
  const items = [{ id: 'contents', kind: 'contents', title: 'Contents', head: 'Contents' }];
  const pg = (id) => `<span class="pg" data-pg="${id}">000</span>`;   // three digits wide: filling it in moves nothing
  const row = (cls, n, title, id) =>
    `<a class="row ${cls}" href="#${id}"><span class="n">${esc(n)}</span><span>${esc(title)}</span><span class="dots"></span>${pg(id)}</a>`;
  const secRows = (c) => c.sections.filter((s) => s.inContents).map((s) => {
    const m = s.title.match(/^(\S+\.\d+)\s+(.*)$/);
    return row('sec', m ? m[1] : '', m ? m[2] : s.title, s.id);
  }).join('');
  const sectionItems = (c) => c.sections.map((s) => ({ id: s.id, kind: 'section', title: s.title, match: s.title, parent: c.id }));
  let contents = '', body = '';

  for (const f of book.front) {
    items.push({ id: f.id, kind: 'front', title: f.title, match: f.match, head: f.head }, ...sectionItems(f));
    contents += row('ch', '', f.title, f.id) + secRows(f);
    body += `<article class="chapter" id="${f.id}">${f.html}</article>\n`;
  }
  for (const p of book.parts) {
    const pid = `part-${p.id}`;
    items.push({ id: pid, kind: 'part', title: `Part ${p.id} · ${p.title}`, match: `Part ${p.id} ${p.title}`, head: `Part ${p.id}` });
    contents += `<div class="grp">Part ${esc(p.id)} · ${esc(p.title)}</div>`;
    body += `<section class="partpage" id="${pid}"><h1><span class="pno">Part ${esc(p.id)}</span> ${esc(p.title)}</h1><ol start="${esc(p.chapters[0].n)}">${p.chapters.map((c) => `<li>${esc(c.title)}</li>`).join('')}</ol></section>\n`;
    for (const c of p.chapters) {
      items.push({ id: c.id, kind: 'chapter', title: `${c.n}. ${c.title}`, match: c.title, head: `${c.n} · ${c.title}`, parent: pid }, ...sectionItems(c));
      contents += row('ch', c.n, c.title, c.id) + secRows(c);
      body += `<article class="chapter" id="${c.id}">${c.html}</article>\n`;
    }
  }
  for (const b of book.back) {
    items.push({ id: b.id, kind: 'back', title: b.title, match: b.title, head: b.head });
    contents += row('ch', '', b.title, b.id);
    body += `<section class="backmatter" id="${b.id}">${b.html}</section>\n`;
  }
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(book.title)}</title>
<style>${book.css}${PRINT_CSS}</style></head>
<body${book.bodyClass ? ` class="${esc(book.bodyClass)}"` : ''}>
<section class="titlepage"><div class="rule"></div><h1>${esc(book.title)}</h1><p class="sub">${esc(book.subtitle)}</p>
${book.note ? `<p class="note">${esc(book.note)}</p>` : ''}
<p class="foot">Printed edition, built ${esc(book.built)}.</p></section>
<section class="contents" id="contents"><h1>Contents</h1>${contents}</section>
${body}
</body></html>`;
  const firstMain = items.find((m) => m.kind === 'part' || m.kind === 'chapter').id;
  return { html: lineify(html), manifest: { title: book.title, subtitle: book.subtitle, built: book.built, firstMain, items } };
}
