// 03-compile-time-and-hash.ts — ctk-c's compile time for real-world programs (realworld/<project>'s manifests), and a
// sha256 of each program's mid text (midfile.ts; symbol suffixes normalized) and Wasm binary, to compare before and after a change. Optional
// instrumentation, to measure its overhead: --instrument trace|time|verify. Rounds: --rounds N (default 3; the first
// round also warms the C library's analysis, so it is reported apart); --program NAME for one program. Run from the repo root:
//   node --conditions=ctk-source ttmp/2026/12/07/CTK-027--*/scripts/03-compile-time-and-hash.ts sqlite doom [--instrument trace]
// Uses the fetched sources (apps/c/realworld/realworld.ts fetch <project>); reads them, runs nothing of theirs.
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileProgram, decodeSource, wasmBinary } from '../../../../../../apps/c/src/index.ts';
import { writeProgram } from '../../../../../../apps/c/src/run/midfile.ts';
import { hosted } from '../../../../../../apps/c/libc/library.ts';
import { expandSources, loadProject, programs } from '../../../../../../apps/c/realworld/manifest.ts';
import { flags, sharedOptions } from '../../../../../../apps/c/realworld/build.ts';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const inst = opt('--instrument');
const rounds = Number(opt('--rounds') ?? 3);
const only = opt('--program');
const tmp = mkdtempSync(join(tmpdir(), 'ctk027-'));
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex').slice(0, 16);

for (const name of args) {
  const p = loadProject(name);
  for (const prog of programs(p.m)) {
    if (only && prog.name !== only) continue;
    const files = expandSources(p, prog.sources);
    const { include, defines, shared } = flags(p, prog);
    const inputs = files.map(f => ({ path: f, text: decodeSource(readFileSync(f)) }));
    const times: number[] = [];
    let out = '';
    let note = '';
    for (let r = 0; r < rounds; r++) {
      const make = (): any[] =>
        inst === 'trace' ? [tk.instruments.trace()] : inst === 'time' ? [tk.instruments.time()] : inst === 'verify' ? [tk.instruments.verify(tk.std.verifySSA)] : [];
      const insts = make();
      const t0 = performance.now();
      const compile = () => compileProgram(inputs, { ...hosted(include), defines, stackSize: prog.stackSize, ...sharedOptions(shared) });
      // without instruments, called directly: the script also times trees from before tk.instrument existed
      const res = insts.length ? tk.instrument(insts, compile) : compile();
      times.push(performance.now() - t0);
      if (r === 0) {
        const f = join(tmp, `${name}-${prog.name}.mid`);
        writeProgram(f, res.program);
        // the symbols' numeric suffixes count the C symbols analyzed in this process (sema's symIds), which depends on
        // what the process analyzed before (the C library's members, cached or not): normalized out
        const text = readFileSync(f, 'utf8').replace(/"([A-Za-z_][A-Za-z0-9_]*)\.\d+"/g, '"$1.N"');
        out = `mid ${sha(text)} wasm ${sha(wasmBinary(res.program))}`;
        const tr = insts[0] as { steps?: unknown[] } | undefined;
        if (tr?.steps) note = ` trace steps ${tr.steps.length}`;
      }
    }
    const rest = times.slice(1);
    const med = rest.length ? rest.sort((a, b) => a - b)[Math.floor(rest.length / 2)] : times[0];
    console.log(`${name}/${prog.name}\tfirst ${times[0].toFixed(0)} ms\tmedian of the rest ${med.toFixed(0)} ms (${rest.map(t => t.toFixed(0)).join(' ')})\t${out}${note}`);
  }
}
