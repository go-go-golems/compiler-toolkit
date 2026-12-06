// 02-cycles-vs-costmodel.ts — CTK-007 rv32 stream: the acceptance check of packages/rv32's cycle model. It runs each C
// program of packages/rv32/test/fixtures/c (int, float, double, cache; plus cache with a host function) twice:
//   - in the original executor, gb-riscv32 costmodel/rv32p4.js (GBRV-003), with params/p4-v1.json;
//   - in packages/rv32's Machine with the CycleModel timing layer and P4_V1;
// and requires every counter to be equal: cycles, instret, events and cycles of each of the 30 classes, predictor
// and cache counts. The original has no ecall (it faults); its `fault` is replaced, for this run only, by emit().
// It also checks that P4_V1 equals the stripped p4-v1.json. On success it writes the original's counters to
// packages/rv32/test/fixtures/cycles.json, which test/cycles.test.ts compares against without gb-riscv32.
//
//   node ttmp/2026/12/05/CTK-007--*/scripts/02-cycles-vs-costmodel.ts [--no-write]
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { Machine, CycleModel, P4_V1, Rv32Fault } from '../../../../../../packages/rv32/src/index.ts';

const require = createRequire(import.meta.url);
const GB = '/home/manuel/code/wesen/2026-12-04--gb-riscv32';
const CM = `${GB}/costmodel`;
const { Machine: P4Machine } = require(`${CM}/rv32p4.js`);
const { loadParams } = require(`${CM}/index.js`);
const params = loadParams(`${CM}/params/p4-v1.json`);
assert.deepEqual(P4_V1, params, 'P4_V1 is not params/p4-v1.json');

const FIX = new URL('../../../../../../packages/rv32/test/fixtures/', import.meta.url);
const STACK_TOP = 0x4ff10000;
// the host function of the "stub" runs: f5 of cache.c replaced by x -> x + 1, costing 17 cycles and 5 instructions
const STUB = { fn: 'f5', cycles: 17, ins: 5 };

interface Run { program: string; stub: boolean }
const runs: Record<string, Run> = {
  int: { program: 'int', stub: false },
  float: { program: 'float', stub: false },
  double: { program: 'double', stub: false },
  cache: { program: 'cache', stub: false },
  'cache+stub': { program: 'cache', stub: true },
};

function original(run: Run, meta: any, bin: Uint8Array, xipEnd: number) {
  const o = new P4Machine(params, { xipEnd, stack: STACK_TOP });
  o.funcs = [];
  o.elf = { symbols: [], sections: [] };
  o.mem.writeBytes(meta.base, bin);
  const out: number[] = [];
  o.fault = function (msg: string, pc: number) {
    if (this.mem.r32(pc) === 0x73 && this.x[17] === 1) { out.push(this.x[10] >>> 0); return; } // emit()
    throw new Error(`${msg} at 0x${(pc >>> 0).toString(16)}`);
  };
  if (run.stub) o.addStub(meta.syms[STUB.fn], (m: any, x: Int32Array) => ({ ret: (x[10]! + 1) | 0, cycles: STUB.cycles, ins: STUB.ins }));
  const t0 = performance.now();
  const a0 = o.call(meta.syms.main, [], { sp: STACK_TOP });
  return { a0, out, counters: o.counters(), ms: performance.now() - t0 };
}

function ours(run: Run, meta: any, bin: Uint8Array, xipEnd: number) {
  const m = new Machine();
  const image = new Uint8Array(meta.end - meta.base + 16);
  image.set(bin);
  m.map('image', meta.base, image, 'rwx');
  m.map('stack', STACK_TOP - 0x10000, 0x10000, 'rw');
  const out: number[] = [];
  m.onEcall = (m) => {
    if (m.x[17] !== 1) throw new Rv32Fault(`ecall ${m.x[17]}`, m.pc - 4);
    out.push(m.x[10]! >>> 0);
  };
  const cm = new CycleModel(m, P4_V1, { xipEnd });
  if (run.stub) cm.stub(meta.syms[STUB.fn], (m) => m.ret(m.x[10]! + 1), () => ({ cycles: STUB.cycles, ins: STUB.ins }));
  const t0 = performance.now();
  const r = cm.call(meta.syms.main, [], { sp: STACK_TOP, limit: 100e6 });
  assert.equal(r.reason, 'return');
  return { a0: r.a0, out, counters: cm.counters(), ms: performance.now() - t0 };
}

const fixture: Record<string, unknown> = {};
let bad = 0;
for (const [name, run] of Object.entries(runs)) {
  const meta = JSON.parse(readFileSync(new URL(`c/${run.program}.json`, FIX), 'utf8'));
  const bin = new Uint8Array(readFileSync(new URL(`c/${run.program}.bin`, FIX)));
  const xipEnd = meta.base + bin.length; // the image's bytes count as the executed image (d.xl2, d.xpsram); .bss does not
  const o = original(run, meta, bin, xipEnd);
  const u = ours(run, meta, bin, xipEnd);
  const same = JSON.stringify(o.counters) === JSON.stringify(u.counters) && o.a0 === u.a0 && JSON.stringify(o.out) === JSON.stringify(u.out);
  const c = o.counters;
  console.log(`${name}: ${same ? 'same' : 'DIFFER'} — ${c.instret} instructions, ${c.cycles.toFixed(3)} cycles (CPI ${(c.cycles / c.instret).toFixed(3)}), ` +
    `${c.mispredicts}/${c.condBranches} mispredicted, L1I ${c.l1i.misses} misses, L1D ${c.l1d.misses}, L2 ${c.l2.misses}, wb ${c.mem.wb}, ${o.out.length} values; ` +
    `original ${o.ms.toFixed(0)} ms, ours ${u.ms.toFixed(0)} ms`);
  if (!same) {
    bad++;
    const flat = (x: any, p = ''): Record<string, unknown> => typeof x === 'object' ? Object.assign({}, ...Object.entries(x).map(([k, v]) => flat(v, p ? `${p}.${k}` : k))) : { [p]: x };
    const fo = flat({ ...o.counters, a0: o.a0, nout: o.out.length }), fu = flat({ ...u.counters, a0: u.a0, nout: u.out.length });
    for (const k of Object.keys(fo)) if (fo[k] !== fu[k]) console.log(`  ${k}: original ${fo[k]}, ours ${fu[k]}`);
  }
  fixture[name] = { program: run.program, xipEnd, stub: run.stub ? STUB : null, a0: o.a0, values: o.out.length, counters: o.counters };
}
if (bad) process.exit(1);
if (!process.argv.includes('--no-write')) {
  const rev = execFileSync('git', ['-C', GB, 'log', '-1', '--format=%h %s', '--', 'costmodel'], { encoding: 'utf8' }).trim();
  writeFileSync(new URL('cycles.json', FIX), JSON.stringify({
    about: 'Counters of gb-riscv32 costmodel/rv32p4.js (GBRV-003) with params/p4-v1.json on the C fixtures; written by ' +
      'ttmp/2026/12/05/CTK-007--*/scripts/02-cycles-vs-costmodel.ts after packages/rv32 CycleModel gave the same counters.',
    costmodel: rev, stack: STACK_TOP, runs: fixture,
  }, null, 1) + '\n');
  console.log('wrote test/fixtures/cycles.json');
}
