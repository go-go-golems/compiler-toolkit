// 06-optimizer-time.ts — mid's optimizer alone (optimizeMid on a clone of a program's unoptimized mid, -O0's output),
// N rounds, to compare its time between trees without the front end's noise. Run from the repo root of each tree:
//   node --conditions=ctk-source --stack-size=4000 ttmp/2026/12/07/CTK-027--*/scripts/06-optimizer-time.ts sqlite sqltest [ROUNDS]
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { compileProgram, decodeSource } from '../../../../../../apps/c/src/index.ts';
import { DATA_BASE } from '../../../../../../apps/c/src/lower/lower.ts';
import { hosted } from '../../../../../../apps/c/libc/library.ts';
import { expandSources, loadProject, programs } from '../../../../../../apps/c/realworld/manifest.ts';
import { flags, sharedOptions } from '../../../../../../apps/c/realworld/build.ts';

const [project = 'sqlite', name = 'sqltest', n = '7'] = process.argv.slice(2);
const p = loadProject(project);
const prog = programs(p.m).find(x => x.name === name)!;
const { include, defines, shared } = flags(p, prog);
const inputs = expandSources(p, prog.sources).map(f => ({ path: f, text: decodeSource(readFileSync(f)) }));
const r = compileProgram(inputs, { ...hosted(include), defines, stackSize: prog.stackSize, ...sharedOptions(shared), optimize: false });
const program = r.program;
const ms: number[] = [];
for (let k = 0; k < Number(n); k++) {
  const ir = program.ir.clone();
  const t0 = performance.now();
  optimizeMid(ir as any, { memoryUB: true, lowestObject: DATA_BASE, wholeProgram: { addressedInData: program.addressedInData, tableFunctions: program.tableFunctions } });
  ms.push(performance.now() - t0);
}
const rest = ms.slice(1).sort((a, b) => a - b);
console.log(`${project}/${name} optimizeMid: first ${ms[0].toFixed(0)} ms, median of the rest ${rest[rest.length >> 1].toFixed(0)} ms, min ${rest[0].toFixed(0)} ms (${ms.map(x => x.toFixed(0)).join(' ')})`);
