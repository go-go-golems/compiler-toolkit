// 05-image-diff.mjs — two code images compared field by field, except what names the compiler: the info string (its
// compiler id: a hash of the compiler's sources and the toolkit's version) and the image CRC-32 over it.
//   node 05-image-diff.mjs REPO A.gbimg B.gbimg      REPO: the checkout whose compiler/image.(js|ts) reads them
// Prints the differing fields (none: "same but the info") and both info strings; exit 1 on a difference.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [repo, a, b] = process.argv.slice(2);
const mod = ['image.ts', 'image.js'].map((f) => path.join(repo, 'compiler', f)).find((f) => fs.existsSync(f));
const { readImage } = await import(pathToFileURL(mod).href);
const [x, y] = [a, b].map((f) => readImage(new Uint8Array(fs.readFileSync(f))));
const differ = [];
for (const k of Object.keys(x)) {
  if (k === 'info' || k === 'crc32') continue;
  const same = k === 'code' ? Buffer.compare(Buffer.from(x.code), Buffer.from(y.code)) === 0 : JSON.stringify(x[k]) === JSON.stringify(y[k]);
  if (!same) differ.push(k);
}
console.log(`${path.basename(a)}: ${differ.length ? `DIFFER in ${differ.join(', ')}` : 'same but the info'}; code ${x.code.length} bytes, ${x.regions.length} regions, ${x.blocks.length} blocks, ${x.relocs.length} relocations`);
console.log(`  info A: ${x.info}\n  info B: ${y.info}`);
process.exit(differ.length ? 1 : 0);
