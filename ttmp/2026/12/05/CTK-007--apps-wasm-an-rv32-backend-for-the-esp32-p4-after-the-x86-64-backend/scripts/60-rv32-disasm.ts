// 60-rv32-disasm.ts — compile a Wasm module (a spec module by name, or a path) with the RV32 backend and print the
// disassembly of every function (or of the ones named), with per-function stats.
//   node --conditions=ctk-source 60-rv32-disasm.ts v1 fac.0.wasm [f1 f2 …]
//   node --conditions=ctk-source 60-rv32-disasm.ts path/to/m.wasm
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { disasm } from '@go-go-golems/rv32';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';
import { FEATURES, specDir } from '../../../../../../apps/wasm/src/spec/runner.ts';

const args = process.argv.slice(2);
let file: string, suite: 'v1' | 'v2' = 'v2';
if (args[0] === 'v1' || args[0] === 'v2') {
  suite = args.shift() as 'v1' | 'v2';
  file = join(specDir(suite), args.shift()!);
} else file = args.shift()!;
if (!existsSync(file)) throw new Error(`no file ${file}`);
const out = compileRv32Image(new Uint8Array(readFileSync(file)), { features: FEATURES[suite], verify: true });
const a = out.assembled;
const syms = [...a.symbols].sort((p, q) => p[1] - q[1]);
for (let k = 0; k < syms.length; k++) {
  const [name, at] = syms[k];
  if (args.length && !args.includes(name)) continue;
  const end = k + 1 < syms.length ? syms[k + 1][1] : a.base + a.text;
  const st = out.stats.find(s => `f${s.name}` === name || s.name === name);
  console.log(`${name}:${st ? `  (${st.values} values, ${st.alloc.slots} slots, ${st.alloc.rounds} rounds, frame ${st.frame})` : ''}`);
  console.log(disasm(a.bytes, a.base, { from: at - a.base, to: end - a.base }).join('\n'));
}
console.log(`${a.insts} instructions, ${a.c16} compressed, ${a.text} bytes; relocs ${a.relocs.length}; unresolved: ${a.unresolved.join(' ')}`);
console.log('times', Object.entries(out.times).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', '));
