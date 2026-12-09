// capture-corpus.ts — `npm run corpus [NAME…]`: run every program of corpus/ (or the ones named, without `.js`) under
// node and keep, beside it, the listing of its own functions (<name>.listing) and what it printed (<name>.stdout). These two files are what the tests read, so
// the tests run on any node; this script needs the node whose V8 the bytecode table is for (capture.ts checks).
import { readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capture, programListing } from '../src/index.ts';

const corpus = join(dirname(fileURLToPath(import.meta.url)), '..', 'corpus');
const named = process.argv.slice(2).map(n => n.replace(/\.js$/, ''));
for (const file of readdirSync(corpus).filter(f => f.endsWith('.js') && (!named.length || named.includes(f.slice(0, -3)))).sort()) {
  const c = capture(join(corpus, file));
  if (c.status !== 0) throw new Error(`${file}: node exited with ${c.status}: ${c.stderr}`);
  const base = join(corpus, file.slice(0, -3));
  writeFileSync(`${base}.listing`, programListing(c.listing, `corpus/${file} under node ${process.version} (V8 ${process.versions.v8}); made by npm run corpus`));
  writeFileSync(`${base}.stdout`, c.stdout);
  console.log(`${file}: ${c.stdout.length} bytes of output`);
}
