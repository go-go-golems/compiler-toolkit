// The seven programs name none of the four predicates, and neither do two others that change clauses and call terms. Is the code
// section of their WebAssembly the same, byte for byte, as before goals could wait? This is a diagnostic: with the same code there is
// nothing to time. Every program has one more global variable, which is 5 bytes in another section.
//   node --conditions=ctk-source --stack-size=4000 01-programs-without-waiting.ts [COMMIT]
import * as now from '../../../../../../apps/prolog/src/index.ts';
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const commit = process.argv[2] ?? '1267400', root = fileURLToPath(new URL('../../../../../../', import.meta.url)), old = mkdtempSync(root + 'apps/prolog/before-');      // inside the workspace, where its packages are found
process.on('exit', () => rmSync(old, { recursive: true, force: true }));
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(1));
execFileSync('bash', ['-c', 'git -C "$1" archive "$2" apps/prolog/src | tar -x --strip-components=2 -C "$3"', 'bash', root, commit, old]);
const before = await import(old + '/src/index.ts') as typeof now;
const MORE = {
  terms: { p: 'twice(G) :- call(G), call(G).  p(1).  p(2).', q: 'findall(X-Y, ( p(X), twice(p(Y)) ), L), copy_term(L, M), catch(twice(q), E, true).' },
  changes: { p: ':- dynamic(c/1).  c(0).  step :- retract(c(M)), !, N is M + 1, assertz(c(N)).', q: 'step, step, c(X).' },
};
/** the bytes of the functions: section 10 */
function code(b: Uint8Array): Uint8Array {
  for (let i = 8; ;) {
    const id = b[i++];
    let size = 0, shift = 0, x: number;
    do { x = b[i++]; size |= (x & 127) << shift; shift += 7; } while (x & 128);
    if (id === 10) return b.subarray(i, i + size);
    i += size;
  }
}
console.log(`| Program | bytes at ${commit} | now | the functions |\n|---|---:|---:|---|`);
for (const [name, { p, q }] of Object.entries({ ...PROGRAMS, ...MORE }) as [string, { p: string; q: string }][]) {
  const [a, b] = [before, now].map(m => { const c = m.prolog.open(p).compile(q); m.optimize(c); return wasmBinary(c.program); });
  console.log(`| ${name} | ${a.length} | ${b.length} | ${Buffer.compare(code(a), code(b)) ? 'different' : 'the same bytes'} |`);
}
