// 01-interpreters.ts: what one bytecode instruction costs in each interpreter, for three loops and two machines, and what
// the same programs cost when they are compiled.
// From the root: node --conditions=ctk-source ttmp/2026/12/23/CTK-GOTO-001*/scripts/01-interpreters.ts [p4,x64,wasm]
import { mid } from '@go-go-golems/ctk-mid';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { EmuRuntime, P4_LAYOUT, compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';
import { CycleModel, P4_V1 } from '@go-go-golems/rv32';
import { toMid } from '@go-go-golems/ctk-meaning';
import { assemble, machineOf } from '../../../../../../packages/meaning/src/code.ts';
import type { Code, Machine } from '../../../../../../packages/meaning/src/code.ts';
import { Dsp } from '../../../../../../packages/meaning/test/dsp.ts';
import { STYLES, engine, titled } from './engines.ts';
import { benchmarks } from './programs.ts';

const KINDS = (process.argv[2] ?? 'p4,x64,wasm').split(',') as ('p4' | 'x64' | 'wasm')[];
const best = (n: number, f: () => void): number => {
  let ms = Infinity;
  for (let k = 0; k < n; k++) { const t = performance.now(); f(); ms = Math.min(ms, performance.now() - t); }
  return ms * 1e6;
};

/** how many instructions a run executes: a walk over the packed code, with the ops' own evals */
export function steps(machine: Machine, code: Code, inputs: number[]): number {
  const dv = new DataView(code.bytes.buffer), r = new Int32Array(256);
  code.params.forEach((q, i) => (r[q] = inputs[i]));
  for (let pc = 0, n = 1; ; n++) {
    const f = machine.forms[code.bytes[pc]], by = (role: string) => f.fields.filter(g => g.role === role), word = (g: { packed: number }) => dv.getInt32(pc + g.packed, true);
    const regs = by('from').map(g => r[code.bytes[pc + g.packed]]), attrs = by('attr'), [target] = by('target'), [to] = by('to');
    if (f.name === 'ret') return n;
    let c: any = 1;
    if (f.op) {
      const near = attrs.filter(g => g.name[0] === '#').map(word), rest = Object.fromEntries(attrs.filter(g => g.name[0] !== '#').map(g => [g.name, word(g)]));
      c = (f.op as any).spec.eval([...regs, ...near], rest);
      if (to) r[code.bytes[pc + to.packed]] = c;
    } else if (f.name === 'jump') c = 0;
    else if (f.name === 'jump/z') c = regs[0];
    else if (f.name === 'jump/is') c = +(regs[0] !== word(attrs[0]));
    else r[code.bytes[pc + to.packed]] = regs[0];
    pc += target && !c ? word(target) : f.packed;
  }
}

for (const opts of [{}, { immediates: true, branches: true }]) {
  const machine = machineOf(Dsp as any, opts), rows: any[] = [];
  for (const p of benchmarks()) {
    const code = assemble(machine, p.mod.fn('f')), small = steps(machine, code, p.small), want = p.mod.run('f', p.small);
    // the timed inputs are smaller than `big` for an interpreter; two loops take the same number of steps in every turn
    const timed = p.name === 'branches' ? [3000, 0] : [p.big[0] / 4, p.big[1]], repeat = p.name === 'branches' ? 40 : 1;
    const each = (small - steps(machine, code, [p.small[0] / 2, p.small[1]])) / (p.small[0] / 2);
    const count = p.name === 'branches' ? steps(machine, code, timed) : Math.round(small + each * (timed[0] - p.small[0]));
    for (const style of STYLES) {
      const row: any = { program: p.name, style: titled(style) };
      for (const kind of KINDS) {
        const e = engine(kind, machine, style);
        e.load(code);
        if (kind === 'p4') {
          const before = e.cycles!(), got = e.run(p.small, code);
          if (got !== want) throw new Error(`${p.name}, ${titled(style)}: ${got} instead of ${want}`);
          row['p4 (cycles)'] = +((e.cycles!() - before) / small).toFixed(1);
        } else {
          for (let k = 0; k < 3; k++) if (e.run(p.small, code) !== want) throw new Error(`${p.name}, ${titled(style)} on ${kind}`);
          row[`${kind} (ns)`] = +(best(4, () => { for (let k = 0; k < repeat; k++) e.run(timed, code); }) / repeat / count).toFixed(2);
        }
        e.close?.();
      }
      rows.push(row);
    }
    const row: any = { program: p.name, style: 'compiled' }, program = toMid(p.mod);
    mid.standard.run(program.ir, {});
    for (const kind of KINDS) {
      if (kind === 'p4') {
        const out = compileRv32Mid(program.module, program.ir.clone()), rt = new EmuRuntime({ checks: false, layout: P4_LAYOUT }), cm = new CycleModel(rt.m, P4_V1);
        rt.exec = l => cm.run(l);
        const inst = rt.instantiate(out.image, () => undefined), before = cm.counters().cycles;
        rt.call((inst.exports.get('f') as any).value, p.small.map(x => BigInt(x >>> 0)));
        row['p4 (cycles)'] = +((cm.counters().cycles - before) / small).toFixed(2);
      } else if (kind === 'x64') {
        const n = nativeInstance(program), type = { params: ['i32', 'i32'], results: ['i32'] } as any;
        row['x64 (ns)'] = +(best(4, () => { for (let k = 0; k < repeat; k++) n.invoke('f', timed as any, type); }) / repeat / count).toFixed(3);
        n.close();
      } else {
        const W = (globalThis as any).WebAssembly, { f } = new W.Instance(new W.Module(wasmBinary(program))).exports;
        for (let k = 0; k < 3000; k++) f(...p.small);
        row['wasm (ns)'] = +(best(4, () => { for (let k = 0; k < repeat; k++) f(...timed); }) / repeat / count).toFixed(3);
      }
    }
    rows.push(row);
  }
  console.log(`a machine of ${machine.forms.length} instructions`);
  console.table(rows);
}
