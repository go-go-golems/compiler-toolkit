// The programs of apps/prolog on the RV32 emulator. This needs the tail calls that pull request 133 (branch
// ctk/meaning-interp) adds to the RV32 backend. Without them compileRv32Mid refuses the first program.
// From the repository root: node --conditions=ctk-source --stack-size=4000 <this file>
import { compileRv32Mid, EmuRuntime } from '@go-go-golems/ctk-backend/rv32';
import { answers, compile, engines, optimize } from '../../../../../../apps/prolog/src/index.ts';
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';
import { load, text } from '../../../../../../apps/prolog/test/reference.ts';
import { compare } from '../../../../../../apps/prolog/test/random.ts';

engines.rv32 = p => {
  const rt = new EmuRuntime({ checks: true }), inst = rt.instantiate(compileRv32Mid(p.module, p.ir.clone()).image, () => undefined);
  const u8 = inst.mem!.region.bytes;
  const call = (f: string, ...args: number[]) => Number(BigInt.asIntN(32, rt.call((inst.exports.get(f) as any).value, args.map(a => BigInt(a >>> 0)))[0] ?? 0n));
  return {
    start: () => call('start'), redo: () => call('redo'), bench: n => call('bench', n), heap: () => call('heap'),
    memory: () => new DataView(u8.buffer, u8.byteOffset), close() {},
  };
};
const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, trailBytes: 1 << 16 };
for (const [name, { p, q }] of Object.entries(PROGRAMS) as [string, { p: string; q: string }][]) {
  const { clauses, goals, vars, machine } = load(p, q), want: string[] = [], most = name === 'queens' ? 5 : 100;
  while (want.length < most && machine.next()) want.push(text(machine.values(vars)));
  const c = compile(clauses, goals, small);
  optimize(c);
  const got = answers(c, engines.rv32(c.program, c.at.end), most).map(text);
  if (JSON.stringify(got) !== JSON.stringify(want)) throw Error(name + ': different answers');
  console.log(`${name}: ${want.length} ${want.length === 1 ? 'answer' : 'answers'}, the same as the textbook's machine`);
}
for (const seed of [21, 22]) console.log(`random programs, seed ${seed}: ${compare('rv32', seed, 100)} of 100 compared, no difference`);
