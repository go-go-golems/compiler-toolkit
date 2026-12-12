// 07-capture-map-fixtures.ts [NAME…] — capture apps/js/test/fixtures/maps/*.js (CTK-JS-018's adversarial programs and
// their training variants) under node 22.23.5, as `npm run corpus` does for corpus/: <name>.listing and <name>.stdout
// beside each program. Run from apps/js: node --conditions=ctk-source <this file>
import { readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { capture, programListing } from '@go-go-golems/ctk-js';

const dir = resolve('test/fixtures/maps');
const named = process.argv.slice(2);
for (const file of readdirSync(dir).filter(f => f.endsWith('.js') && (!named.length || named.some(n => f.startsWith(n)))).sort()) {
  const c = capture(join(dir, file));
  if (c.status !== 0) throw new Error(`${file}: node exited with ${c.status}: ${c.stderr}`);
  const base = join(dir, file.slice(0, -3));
  writeFileSync(`${base}.listing`, programListing(c.listing, `test/fixtures/maps/${file} under node ${process.version}; made by CTK-JS-018 scripts/07-capture-map-fixtures.ts`));
  writeFileSync(`${base}.stdout`, c.stdout);
  console.log(`${file}: ${c.stdout.trim()}`);
}
