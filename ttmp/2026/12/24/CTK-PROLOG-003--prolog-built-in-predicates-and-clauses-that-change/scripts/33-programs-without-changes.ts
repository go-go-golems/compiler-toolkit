// The seven programs change no clauses. Is their WebAssembly the same, byte for byte, as before clauses could change (commit 8bd2c17)?
// The seven bytes in five of them are the second parameter of `$copy`, which arithmetic errors use.
//   node --conditions=ctk-source --stack-size=4000 33-programs-without-changes.ts
import * as now from '../../../../../../apps/prolog/src/index.ts';
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../../../', import.meta.url)), old = mkdtempSync(root + 'apps/prolog/before-');          // inside the workspace, where its packages are found
const end = () => rmSync(old, { recursive: true, force: true });
process.on('exit', end);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(1));
execFileSync('bash', ['-c', `git -C "$1" archive 8bd2c17 apps/prolog/src | tar -x --strip-components=2 -C "$2"`, 'bash', root, old]);
const before = await import(old + '/src/index.ts') as typeof now;
for (const [name, { p, q }] of Object.entries(PROGRAMS) as [string, { p: string; q: string }][]) {
  const [a, b] = [before, now].map(m => { const c = m.prolog.open(p).compile(q); m.optimize(c); return wasmBinary(c.program); });
  console.log(`${name.padEnd(8)} ${String(a.length).padStart(6)} ${String(b.length).padStart(6)} bytes  ${Buffer.compare(a, b) ? 'different' : 'the same'}  ${createHash('sha256').update(b).digest('hex').slice(0, 12)}`);
}
