// 02-adapter-node.ts — the workbench's ctk-c adapter (apps/workbench/src/ctk.ts) under node, on the built-in projects:
// compile time, trace size, Wasm output equal to ctk-c's wasmBinary. Usage (repository root):
//   node --conditions=ctk-source --stack-size=4000 <this> [project ids…]
import { wasmBinary } from '@go-go-golems/ctk-c';
import { buildLibcPack } from '../../../../../../apps/workbench/build/libc-pack.ts';
import { gatherProjects } from '../../../../../../apps/workbench/build/projects.ts';
import { ctkAdapter } from '../../../../../../apps/workbench/src/ctk.ts';

const want = process.argv.slice(2);
const pack = buildLibcPack(s => console.log(s));
const projects = gatherProjects(s => console.log(s)).filter(p => !want.length || want.includes(p.spec.id));
const a = ctkAdapter({ libc: pack });
for (const p of projects) {
  const r = await a.compile(p.files, p.spec.compile, () => {});
  if (!r.ok) {
    console.log(p.spec.id, 'FAILED', r.diagnostics.slice(0, 3));
    continue;
  }
  const traceBytes = JSON.stringify(r.trace).length;
  const o = await a.output('wasm', () => {});
  const same = Buffer.from(o.binary!).equals(Buffer.from(wasmBinary(a.program()!)));
  const steps = Object.entries(r.trace.functions).map(([f, s]) => `${f}:${s.length}/${s.filter(x => x.changed).length}`).join(' ');
  console.log(`${p.spec.id}: ${Math.round(r.ms)} ms, ${r.functions.length} fns, ${JSON.stringify(r.stats)}, trace ${traceBytes} B (${steps}), wasm ${o.binary!.length} B in ${Math.round(o.ms)} ms, same as wasmBinary: ${same}`);
  console.log('  stages:', r.trace.stages.map(s => `${s.group}/${s.name} ${Math.round(s.ms)}ms×${s.runs}`).join(', '));
}
