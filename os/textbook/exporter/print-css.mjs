// The print layout. It is added after the book's own CSS (reader/kiln.css), so the book keeps its type and colours
// and loses only what makes no sense on paper. US Letter; the top margin leaves room for the running head that
// stamp.py draws, and the side margins (1 in) must match LEFT and RIGHT there.
// The !important rules beat the book's scoped selectors, such as `.doc pre.src`.
export const PRINT_CSS = `
@page { size: Letter; margin: 0.95in 1in 0.8in 1in; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
:root, :root[data-theme] { color-scheme: light; }
body { background: #fff; margin: 0; }

/* the book's own print sizes: 10.5 pt text on a 6.5 in measure */
.doc { max-width: none !important; padding: 0 !important; font-size: 10.5pt !important; line-height: 1.5 !important; }
.doc h1 { font-size: 22pt !important; line-height: 1.12 !important; margin: 0 0 10pt !important; }
.doc h1 + p { font-size: 11pt !important; }
.doc h2 { font-size: 12.5pt !important; margin: 20pt 0 6pt !important; padding-top: 7pt !important; }
.doc h3 { font-size: 11pt !important; }
.doc p, .doc li { orphans: 3; widows: 3; }
.doc table, table.t { font-size: 8.4pt !important; min-width: 0 !important; }
.doc td code, .doc th code { font-size: 7.6pt; overflow-wrap: anywhere; }
.callout { font-size: 9.6pt; }
figure.fig figcaption, .walk-cap { font-size: 8.6pt !important; line-height: 1.45 !important; }
.eyebrow { font-size: 8.6pt; color: #737373; margin: 0 0 6pt; letter-spacing: .02em; }
.eyebrow b { color: #1a1a1a; }

/* what only works on screen */
nav, button, form, input, select, textarea, .no-print, .walk-dots, nav.toc { display: none !important; }
pre, .scroll, table, .tablewrap-x { overflow: visible !important; max-height: none !important; }

/* chapters start on a new page; headings stay with what follows; small blocks are not split */
.chapter, .partpage, .backmatter { break-before: page; }
.callout.try { break-after: avoid; }
h1, h2, h3 { break-after: avoid; }
figure, tr, .callout, .walk-frame, .ref, .skframe { break-inside: avoid; }
svg { max-width: 100%; height: auto; max-height: 8.2in; }

/* code: one block per line, so a long line wraps with a hanging indent instead of running off the page */
pre, pre.src, .doc pre.src { white-space: pre-wrap !important; font-size: 7.6pt !important; line-height: 1.45 !important; }
pre .ln { display: block; padding-left: 3ch; text-indent: -3ch; }
/* a box split across two pages gets its border on both halves */
pre, .callout { -webkit-box-decoration-break: clone; box-decoration-break: clone; }

/* walkthroughs: every frame, one under the other */
figure.walk { padding-bottom: 4pt; }
.walk-bar { border-bottom: 0 !important; padding-bottom: 0 !important; }
.walk-frame { display: block !important; border-top: 1px solid #d6d6d6; padding-top: 6pt; margin-top: 6pt; }
.walk-frame:first-child { border-top: 0; margin-top: 0; }
.walk-cap { min-height: 0 !important; }

/* a sketch, as a Try it sets it */
.skframe { margin: -4pt 0 12pt; padding: 6pt 0 0; }
.skframe img { display: block; width: 100%; max-height: 5.2in; object-fit: contain; object-position: left top; border: 1px solid #ededed; }
.skframe figcaption { font-size: 8.4pt; color: #737373; margin-top: 4pt; }
.sk { font-style: italic; }
a.xref, a.cite { color: inherit; text-decoration: none; }
a.cite { border-bottom: 0.5pt solid #e2001a; }

/* the printed edition's own pages */
.titlepage { height: 9.1in; display: flex; flex-direction: column; break-after: page; }
.titlepage .rule { width: 56pt; height: 5pt; background: #e2001a; margin: 1.2in 0 18pt; }
.titlepage h1 { font: 700 34pt/1.06 Arial, Helvetica, sans-serif; margin: 0 0 10pt; letter-spacing: -.01em; }
.titlepage .sub { font-size: 15pt; color: #575757; margin: 0; }
.titlepage .note { font-size: 10pt; color: #575757; margin: 28pt 0 0; max-width: 5in; line-height: 1.5; }
.titlepage .foot { margin-top: auto; font-size: 8.6pt; color: #575757; border-top: 1px solid #111; padding-top: 8pt; }
.contents h1 { margin-bottom: 12pt; }
.contents .grp { font-size: 8pt; letter-spacing: .06em; text-transform: uppercase; color: #737373; margin: 12pt 0 2pt; break-after: avoid; }
.contents .row { display: flex; align-items: baseline; gap: 5pt; padding: 1.4pt 0; color: inherit; text-decoration: none; break-inside: avoid; }
.contents .row.ch { font-weight: 700; margin-top: 5pt; font-size: 10pt; break-after: avoid; }
.contents .row.sec { font-size: 8.6pt; padding-left: 26pt; color: #575757; }
.contents .row .n { min-width: 26pt; color: #e2001a; }
.contents .row.sec .n { color: #575757; }
/* the leader: no transform here. A transformed element is painted into every page's content stream. */
.contents .row .dots { flex: 1; border-bottom: 1px dotted #bbb; position: relative; top: -3pt; }
.contents .row .pg { min-width: 3.2ch; text-align: right; font-variant-numeric: tabular-nums; }
.partpage { height: 9in; display: flex; flex-direction: column; justify-content: center; break-after: page; }
.partpage h1 { font-size: 26pt !important; }
.partpage h1 .pno { display: block; font-size: 11pt; color: #e2001a; letter-spacing: .06em; text-transform: uppercase; margin-bottom: 8pt; }
.partpage ol { font-size: 10pt; color: #575757; padding-left: 18pt; margin: 16pt 0 0; }
.refs .ref { margin: 0 0 7pt; font-size: 8.8pt; line-height: 1.4; }
.refs .ref p { margin: 0; }
.refs .ref .about { color: #575757; }
.refs .ref .links, .refs .ref .cited { color: #737373; font-size: 8pt; overflow-wrap: anywhere; }
.refs .ref .links a { color: inherit; }
`;
