// 01-front-ladder.ts — the ladder's rungs through our front end only, on ign (and native with --native): bundles and
// node's output are made once into WORK (default /tmp/ctk-js-019-ladder) and reused.
//   node --conditions=ctk-source ttmp/…/scripts/01-front-ladder.ts [rung…] [--native] [--work DIR]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const APP = resolve(import.meta.dirname, '../../../../../../apps/js');
const { capture } = await import(join(APP, 'src/index.ts'));
const { bundle, runFront } = await import(join(APP, 'ladder/ladder.ts'));
const { fetchLadder, MANIFEST } = await import(join(APP, 'ladder/fetch.ts'));
const args = process.argv.slice(2);
const work = args.includes('--work') ? args[args.indexOf('--work') + 1] : '/tmp/ctk-js-019-ladder';
mkdirSync(work, { recursive: true });
const named = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--work');
const modules = fetchLadder({ offline: true });
for (const rung of MANIFEST.rungs) {
  if (named.length && !named.includes(rung.name)) continue;
  const file = join(work, `${rung.name}.bundle.js`);
  const out = join(work, `${rung.name}.stdout`);
  if (!existsSync(file) || !existsSync(out)) {
    bundle(rung, modules, work);
    writeFileSync(out, capture(file, { timeout: 120000 }).stdout);
  }
  const r = { front: new Map() };
  const t0 = Date.now();
  if (!args.includes('--native')) process.env['CTK_FRONT_NO_NATIVE'] = '1';
  runFront(r, readFileSync(file, 'utf8'), readFileSync(out, 'utf8'));
  for (const [col, c] of r.front) console.log(`${rung.name.padEnd(16)} ${col.padEnd(13)} ${c.outcome.padEnd(5)} ${c.ms} ms  ${c.outcome === 'pass' ? '' : c.why}`);
  console.log(`${rung.name}: ${Date.now() - t0} ms`);
}
