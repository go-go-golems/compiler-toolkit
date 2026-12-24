// The print layout. It is added after the web page's own CSS, so the book keeps its type and colours and loses only
// what makes no sense on paper. US Letter; the top margin leaves room for the running head that stamp.py draws.
// Type sizes stay the book's: give it a few print sizes of its own (the sample's are in sample/book.mjs).
// The !important rules beat a book's scoped selectors, such as `.book pre`.
export const PRINT_CSS = `
@page { size: Letter; margin: 0.95in 0.88in 0.8in 0.88in; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { background: #fff; }

/* what only works on screen */
nav, button, form, input, select, textarea, .no-print { display: none !important; }
pre, .scroll, table { overflow: visible !important; max-height: none !important; }
:root, :root[data-theme] { color-scheme: light; }

/* chapters start on a new page; headings stay with what follows; small blocks are not split */
.chapter { break-before: page; }
h1, h2, h3 { break-after: avoid; }
p { orphans: 3; widows: 3; }
figure, tr, .callout { break-inside: avoid; }
svg { max-width: 100%; height: auto; }

/* code: one block per line, so a long line wraps with a hanging indent instead of running off the page */
pre { white-space: pre-wrap !important; }
pre .ln { display: block; padding-left: 3ch; text-indent: -3ch; }
/* a box split across two pages gets its border on both halves */
pre, .lab { -webkit-box-decoration-break: clone; box-decoration-break: clone; }

/* the printed edition's own pages */
.titlepage { height: 9.1in; display: flex; flex-direction: column; break-after: page; }
.titlepage .rule { width: 56pt; height: 5pt; background: #d1001a; margin: 1.2in 0 18pt; }
.titlepage h1 { font-size: 34pt; line-height: 1.06; margin: 0 0 10pt; }
.titlepage .sub { font-size: 15pt; color: #575757; margin: 0; }
.titlepage .foot { margin-top: auto; font-size: 8.6pt; color: #575757; border-top: 1px solid #111; padding-top: 8pt; }
.contents h1 { margin-bottom: 14pt; }
.contents .row { display: flex; align-items: baseline; gap: 5pt; padding: 1.6pt 0; color: inherit; text-decoration: none; break-inside: avoid; }
.contents .row.ch { font-weight: 700; margin-top: 6pt; }
.contents .row.sec { font-size: 8.7pt; padding-left: 22pt; color: #575757; }
.contents .row .n { min-width: 26pt; color: #d1001a; }
.contents .row.sec .n { color: #575757; }
/* the leader: no transform here. A transformed element is painted into every page's content stream, and the
   PDF grew from 5 to 25 MB before this was a plain offset. */
.contents .row .dots { flex: 1; border-bottom: 1px dotted #bbb; position: relative; top: -3pt; }
.contents .row .pg { min-width: 3.2ch; text-align: right; font-variant-numeric: tabular-nums; }
`;
