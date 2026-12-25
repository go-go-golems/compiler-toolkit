// The seven programs have no tables. Is their WebAssembly the same, byte for byte, as in the commit BEFORE this ticket?
//   node --conditions=ctk-source --stack-size=4000 03-programs-without-tables.ts BEFORE
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const commit = process.argv[2], app = fileURLToPath(new URL('../../../../../../apps/prolog/', import.meta.url)), old = mkdtempSync(app + 'before-');          // inside the workspace, where its packages are found
const end = () => rmSync(old, { recursive: true, force: true });
process.on('exit', end);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(1));
execFileSync('bash', ['-c', 'cd "$1" && git archive "$2" src | tar -x -C "$3"', 'bash', app, commit, old]);
const [before, now] = await Promise.all([old + '/', app].map(dir => import(dir + 'src/index.ts'))) as (typeof import('../../../../../../apps/prolog/src/index.ts'))[];
for (const [name, { p, q }] of Object.entries(PROGRAMS) as [string, { p: string; q: string }][]) {
  const [a, b] = [before, now].map(m => { const c = m.prolog.open(p).compile(q); m.optimize(c); return wasmBinary(c.program); });
  console.log(`${name.padEnd(8)} ${String(a.length).padStart(6)} ${String(b.length).padStart(6)} bytes  ${Buffer.compare(a, b) ? 'different' : 'the same'}  ${createHash('sha256').update(b).digest('hex').slice(0, 12)}`);
}
