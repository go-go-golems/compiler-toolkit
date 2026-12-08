// 02-apply-edits.mjs — exact-text replacements in one file, each old text required to occur exactly once.
//   node 02-apply-edits.mjs FILE < EDITS
// EDITS is a sequence of blocks:
//   @@@ old            the text to replace (lines up to the next marker; the last newline is not part of it)
//   @@@ new            its replacement
//   @@@ end
// Every block is checked before anything is written: on any missing or ambiguous old text, nothing changes.
import fs from 'node:fs';

const file = process.argv[2];
const spec = fs.readFileSync(0, 'utf8');
let src = fs.readFileSync(file, 'utf8');
const blocks = [];
const re = /^@@@ old\n([\s\S]*?)\n?^@@@ new\n([\s\S]*?)\n?^@@@ end$/gm;
for (const m of spec.matchAll(re)) blocks.push([m[1], m[2]]);
if (!blocks.length) { console.error('no edit blocks'); process.exit(2); }
let bad = 0;
for (const [i, [o, n]] of blocks.entries()) {
  const k = src.split(o).length - 1;
  if (k !== 1) { console.error(`edit ${i + 1}: old text found ${k} times:\n${o.slice(0, 200)}`); bad++; continue; }
  src = src.replace(o, () => n);
}
if (bad) { console.error(`${bad} of ${blocks.length} edits failed; ${file} unchanged`); process.exit(1); }
fs.writeFileSync(file, src);
console.log(`${file}: ${blocks.length} edits`);
