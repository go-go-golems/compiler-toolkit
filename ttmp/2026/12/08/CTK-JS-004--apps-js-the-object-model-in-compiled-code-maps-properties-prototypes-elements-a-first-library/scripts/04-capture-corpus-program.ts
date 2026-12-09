// 04-capture-corpus-program.ts — capture the corpus programs named on the command line, as tools/capture-corpus.ts
// (`npm run corpus`) captures every one, without rewriting the others' listings: under a node other than 22.23.5
// `npm run corpus` rewrites every listing's header. Run it under node 22.23.5 itself, so that the header names it.
//
// Usage (from the repository root):
//   ~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node --conditions=ctk-source \
//     ttmp/2026/12/08/CTK-JS-004--…/scripts/04-capture-corpus-program.ts regexps.js arrays.js
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { capture, programListing } from '../../../../../../apps/js/src/index.ts';

const corpus = new URL('../../../../../../apps/js/corpus/', import.meta.url).pathname;
if (process.version !== 'v22.23.5') throw new Error(`run this under node v22.23.5, not ${process.version}`);
for (const file of process.argv.slice(2)) {
  const c = capture(join(corpus, file));
  if (c.status !== 0) throw new Error(`${file}: node exited with ${c.status}: ${c.stderr}`);
  const base = join(corpus, file.slice(0, -3));
  writeFileSync(`${base}.listing`, programListing(c.listing, `corpus/${file} under node ${process.version} (V8 ${process.versions.v8}); made by npm run corpus`));
  writeFileSync(`${base}.stdout`, c.stdout);
  console.log(`${file}: ${c.stdout.length} bytes of output`);
}
