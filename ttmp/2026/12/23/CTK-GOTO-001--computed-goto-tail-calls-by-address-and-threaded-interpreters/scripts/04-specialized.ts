// 04-specialized.ts: the interpreter with one switch, specialized by Mid's specializer to one fixed program, compared
// with that program for every input. First the three loops of programs.ts, then random programs without loops. The loops
// are simplified before the comparison: `compare` pairs what goes around two loops, and the interpreter's loop also
// carries copies and constants.
// From the root: node --conditions=ctk-source ttmp/2026/12/23/CTK-GOTO-001*/scripts/04-specialized.ts [PROGRAMS] [SEED]
import { tk } from '@go-go-golems/compiler-toolkit';
import { gvnFunction, simplifyFunction, specializeMid, verifyMid } from '@go-go-golems/ctk-mid';
import { compare } from '@go-go-golems/ctk-meaning';
import { assemble, machineOf } from '../../../../../../packages/meaning/src/code.ts';
import type { Machine } from '../../../../../../packages/meaning/src/code.ts';
import { random } from '../../../../../../packages/meaning/src/compare.ts';
import { interpreter, withMemory } from '../../../../../../packages/meaning/src/machine.ts';
import { Dsp } from '../../../../../../packages/meaning/test/dsp.ts';
import { randomDsp } from '../../../../../../packages/meaning/test/programs.ts';
import { benchmarks } from './programs.ts';

/** f(x, y): the interpreter called on the code of `mod`, which is a constant of the module, then specialized to it */
function specialized(machine: Machine, mod: any, clean = false) {
  const { bytes } = assemble(machine, mod.fn('f')), p = withMemory(16);
  p.datas.push({ at: 1024, bytes: new Uint8Array(bytes) });
  interpreter(machine, { specialize: 2, into: p });
  const f = p.declare('f', ['i32', 'i32'], ['i32']);
  p.define(f, (b, x, y) => b.ret(b.call(b['i32.const'](1024), b['i32.const'](bytes.length), x, y, { func: p.index('run'), ty: 'i32' })));
  p.exportFunction('f', f);
  const program = p.finish(), report = specializeMid(program.ir as never, { data: program.module.datas });
  if (report.refused.length) throw new Error(JSON.stringify(report.refused));
  if (clean) {
    program.ir.apply(tk.pass('clean').run((fn: any) => { if (fn.name === 'f') for (const pass of [simplifyFunction, gvnFunction, simplifyFunction]) pass(fn, {}); }));
    program.ir.apply(tk.std.dce);
  }
  program.ir.apply(verifyMid);
  return program.ir.fn('f') as any;
}

const PROGRAMS = +(process.argv[2] ?? 600), pick = random(+(process.argv[3] ?? 1));
for (const opts of [{}, { immediates: true, branches: true }]) {
  const machine = machineOf(Dsp as any, opts), count: Record<string, number> = { equal: 0, different: 0, unknown: 0 };
  for (const { name, mod } of benchmarks())
    console.log(`${machine.forms.length} instructions, ${name}: ${compare(mod.fn('f'), specialized(machine, mod, true), { ms: 20_000, conflicts: 200_000 }).verdict}`);
  for (let n = 0; n < PROGRAMS; n++) {
    const mod = randomDsp(pick), r = compare(mod.fn('f'), specialized(machine, mod), { ms: 3000, conflicts: 30_000 });
    count[r.verdict]++;
    if (r.verdict !== 'equal') console.log(r, String(mod.fn('f')));
  }
  console.log(`${machine.forms.length} instructions, ${PROGRAMS} random programs: ${JSON.stringify(count)}`);
}
