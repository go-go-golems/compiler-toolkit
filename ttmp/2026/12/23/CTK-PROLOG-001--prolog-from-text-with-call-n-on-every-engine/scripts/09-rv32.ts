// The RV32 emulator as an engine: what it needs, the same answers as Wasm, its time, and cycles on the P4 cycle model.
import { compileRv32Mid, EmuRuntime, P4_LAYOUT } from '@go-go-golems/ctk-backend/rv32';
import { CycleModel, P4_V1 } from '@go-go-golems/rv32';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { answers, compile, engines, optimize } from '../apps/prolog/src/index.ts';
import type { Engine } from '../apps/prolog/src/index.ts';
import { PROGRAMS } from '../apps/prolog/bench/programs.mjs';
import { load, text } from '../apps/prolog/test/reference.ts';
import { solve } from './solve.ts';
const layout = { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000] as [number, number], mems: [0x48000000, 0x4b000000] as [number, number] };
function rv32(p: MidProgram, model = false): Engine & { cycles(): number; codeBytes: number } {
  const out = compileRv32Mid(p.module, p.ir.clone()), rt = new EmuRuntime(model ? { checks: false, layout } : { checks: true });
  const cm = model ? new CycleModel(rt.m, P4_V1) : undefined;
  if (cm) rt.exec = l => cm.run(l);
  const inst = rt.instantiate(out.image, () => undefined), bytes = inst.mem!.region.bytes;
  const call = (name: string, ...xs: number[]) => Number(BigInt.asIntN(32, rt.call((inst.exports.get(name) as any).value, xs.map(x => BigInt(x >>> 0)))[0]!));
  return { start: () => call('start'), redo: () => call('redo'), bench: n => call('bench', n), heap: () => call('heap'), memory: () => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), close() {}, cycles: () => cm!.counters().cycles, codeBytes: out.assembled.bytes.length };
}
engines.rv32 = p => rv32(p);
for (const [p, q] of [['p(1). p(2). p(3).', 'G = (p(X), X > 1), G'], ['p(1). p(2).', 'call(p, X), throw(late(X))'], ['p(1).', 'nosuch(1)']]) {
  const t = performance.now(); console.log(q, '|', solve(p, q, { engine: 'rv32', opt: true }), '| wasm', solve(p, q, { opt: true }), '|', (performance.now() - t).toFixed(0), 'ms for both');
}
const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, trailBytes: 1 << 16, symbolBytes: 1 << 16 };
for (const name of ['nrev', 'deriv', 'qsort', 'primes']) {
  const { p, q } = (PROGRAMS as any)[name], { clauses, goals, vars, machine } = load(p, q), want: string[] = [];
  while (want.length < 2 && machine.next()) want.push(text(machine.values(vars)));
  const row = [name.padEnd(7)];
  for (const heapTop of ['argument', 'global'] as const) {
    const c = compile(clauses, goals, { ...small, heapTop }); optimize(c);
    const same = answers(c, rv32(c.program), 2).map(text).join() === want.join(), t = performance.now(), e = rv32(c.program, true);
    e.start(); const warm = e.cycles(); e.start();
    row.push(`heapTop ${heapTop}: ${same ? 'same answers' : 'DIFFERENT'}, ${e.cycles() - warm} cycles, ${e.codeBytes} B, ${(performance.now() - t).toFixed(0)} ms`);
  }
  console.log(row.join(' | '));
}
