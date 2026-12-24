// Render the print document to a PDF:  node pdf.mjs print.html manifest.json book.pdf
//
// Chromium cannot number the pages of a table of contents (CSS target-counter is not implemented), so the document
// is rendered twice. The first rendering's outline, which Chromium builds from the headings, tells where every
// chapter and section starts; those numbers replace the contents' placeholders, which have the same width; the
// second rendering is checked to put every heading on the same page. stamp.py then draws the running heads and
// folios, sets the page labels and writes an outline nested by chapter and section.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { writeFileSync, unlinkSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [input, manifestPath, out] = process.argv.slice(2).map((p) => resolve(p));
const here = dirname(fileURLToPath(import.meta.url));
const tmp = (name) => out.replace(/\.pdf$/, `.${name}.pdf`);
const py = (...args) => execFileSync('python3', [join(here, 'stamp.py'), ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const page = await browser.newPage();
await page.goto('file://' + input, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const render = (path) => page.pdf({ path, outline: true, tagged: true, preferCSSPageSize: true, printBackground: true, timeout: 600000 });

// pass 1: where does each heading land?
await render(tmp('pass1'));
const first = JSON.parse(py('pages', tmp('pass1'), manifestPath));
const start = first.at[first.firstChapter].page;               // page 1 of the arabic numbering
const roman = (n) => [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
const label = (p) => (p < start ? roman(p + 1) : String(p - start + 1));
const numbers = Object.fromEntries(Object.entries(first.at).map(([id, x]) => [id, label(x.page)]));
await page.evaluate((nums) => { for (const el of document.querySelectorAll('.pg')) el.textContent = nums[el.dataset.pg] ?? '?'; }, numbers);

// pass 2: the same layout, with the numbers filled in
await render(tmp('pass2'));
const second = JSON.parse(py('pages', tmp('pass2'), manifestPath));
const moved = Object.keys(first.at).filter((id) => first.at[id].page !== second.at[id].page);
if (moved.length || first.count !== second.count) throw new Error(`pass 2 moved ${moved.join(', ')}`);
await browser.close();

writeFileSync(out.replace(/\.pdf$/, '.pages.json'), JSON.stringify(second));
py('stamp', tmp('pass2'), manifestPath, out.replace(/\.pdf$/, '.pages.json'), tmp('stamped'));
// object streams and full compression roughly halve the file; qpdf is optional
try { execFileSync('qpdf', ['--object-streams=generate', '--recompress-flate', '--compression-level=9', tmp('stamped'), out]); }
catch { execFileSync('cp', [tmp('stamped'), out]); }
for (const f of ['pass1', 'pass2', 'stamped']) unlinkSync(tmp(f));
console.log(`${out}: ${second.count} pages, ${(statSync(out).size / 1024).toFixed(0)} KB`);
