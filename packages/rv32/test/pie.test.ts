// pie.test.ts — PIE, the ESP32-P4's vector extension (src/pie.ts, src/pie-ops.ts): the encoder and the disassembler
// against GNU as and objdump (test/fixtures/pie-gas.json, written by tools/pie-table.ts), the semantics against the
// board (test/fixtures/pie-board.json: CTK-009 S4's probe records), the emulator and the cycle model's PIE costs
// (measured on the board: one issue slot per instruction, latency 2 for multiplies, loads and movi.*.a, a load of the
// 16 bytes just stored waits 2 cycles).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assemble, decode32, format, printAs, encodePie, decodePie, pieExec, pieState, pieRegs, PIE_NAMES, Machine, CycleModel,
  P4_V1, X, XNAMES, diffCounters, type Inst, type PieMem,
} from '@go-go-golems/rv32';

const gas = JSON.parse(readFileSync(new URL('./fixtures/pie-gas.json', import.meta.url), 'utf8')) as { samples: [string, number[], number, string][] };
const board = JSON.parse(readFileSync(new URL('./fixtures/pie-board.json', import.meta.url), 'utf8')) as { semRows: [string, string, string, string, string][]; memRows: unknown[][] };

test('every sample of GNU as: the same word, and objdump\'s text back', () => {
  const names = new Set<string>();
  for (const [name, args, word, text] of gas.samples) {
    names.add(name);
    assert.equal(encodePie(name, args), word, `${name} ${args}`);
    const d = decode32(word)!;
    assert.ok(d, `${name}: ${word.toString(16)} does not decode`);
    assert.equal(d.op, name);
    assert.deepEqual(d.args, args);
    assert.equal(format(d, 0), text);
  }
  assert.deepEqual([...names].sort(), [...PIE_NAMES].sort());
  assert.equal(PIE_NAMES.length, 124);
});

test('assemble and printAs take PIE instructions (args), 4 bytes each, with and without rvc', () => {
  const code: Inst[] = gas.samples.slice(0, 400).map(([op, args]) => ({ op, args }));
  for (const rvc of [true, false]) {
    const e = assemble([{ name: 'f', code }], { base: 0x40000000, rvc });
    assert.ok(e.bytes.length >= 4 * code.length && e.bytes.length < 4 * code.length + 16); // + alignment padding
    const dv = new DataView(e.bytes.buffer, e.bytes.byteOffset);
    gas.samples.slice(0, 400).forEach(([, , w], i) => assert.equal(dv.getUint32(4 * i, true), w));
  }
  const text = printAs([{ name: 'f', code: [{ op: 'esp.vld.128.ip', args: [0, X.a2, -16] }, { op: 'esp.vadd.s8', args: [2, 0, 1] }] }]);
  assert.match(text, /esp\.vld\.128\.ip q0, a2, -16\n/);
  assert.match(text, /esp\.vadd\.s8 q2, q0, q1\n/);
});

test('the encoder refuses what as refuses', () => {
  assert.throws(() => encodePie('esp.vld.128.ip', [0, X.t0, 0]), /not a PIE register/); // x5: not in x8-x15, x24-x31
  assert.throws(() => encodePie('esp.movx.w.sar', [X.a6]), /not a PIE register/);
  assert.throws(() => encodePie('esp.vld.128.ip', [0, X.a2, 8]), /step 16/);
  assert.throws(() => encodePie('esp.vld.128.ip', [0, X.a2, 2048]), /-2048\.\.2032/);
  assert.throws(() => encodePie('esp.vadd.s8', [8, 0, 1]), /not a q register/);
  assert.throws(() => encodePie('esp.vadd.s64', [0, 0, 1]), /not a supported PIE instruction/);
  assert.equal(decodePie(0x00000033), null);
});

// ------------------------------------------------------------------ the board's results
function parse(line: string): { name: string; args: number[] } {
  const t = line.trim(), sp = t.indexOf(' ');
  const name = sp < 0 ? t : t.slice(0, sp);
  const args = sp < 0 ? [] : t.slice(sp + 1).split(',').map((o) => o.trim()).map((o) => {
    if (/^q[0-7]$/.test(o)) return Number(o.slice(1));
    const xi = (XNAMES as readonly string[]).indexOf(o);
    return xi >= 0 ? xi : Number(o);
  });
  return { name, args };
}
const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean).map(parse);
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

test(`semantics: ${board.semRows.length} cases measured on the board`, () => {
  const noMem: PieMem = { load8: () => { throw new Error('no memory'); }, store8: () => { throw new Error('no memory'); }, access: () => {} };
  for (const [name, pre, op, input, output] of board.semRows) {
    const inp = Buffer.from(input, 'hex'), out = Buffer.from(output, 'hex');
    const s = pieState();
    s.q.set(inp.subarray(0, 64));
    const x = new Int32Array(32);
    for (let k = 0; k < 4; k++) x[12 + k] = inp.readInt32LE(64 + 4 * k);
    // the control registers before the instruction: as the board reports them after it (pre and the instructions
    // that write them set them again)
    s.sar = out.readUInt32LE(80);
    s.sarBytes = out.readUInt32LE(84);
    s.cfg = out.readUInt32LE(88);
    s.fft = out.readUInt32LE(92);
    for (const l of [...lines(pre), ...lines(op)]) pieExec(s, x, l.name, l.args, noMem);
    const got = new Uint8Array(96);
    got.set(s.q.subarray(0, 64));
    const gv = new DataView(got.buffer);
    for (let k = 0; k < 4; k++) gv.setInt32(64 + 4 * k, x[12 + k]!, true);
    [s.sar, s.sarBytes, s.cfg, s.fft].forEach((v, k) => gv.setUint32(80 + 4 * k, v, true));
    assert.equal(hex(got), output, `${name}: ${pre ? pre + '; ' : ''}${op}`);
  }
});

test(`memory: ${board.memRows.length} loads and stores measured on the board`, () => {
  const B = 0x1000;
  for (const [op, offset, xv, pat, q0in, q1in, q0, q1, q2, regDelta, sarBytes, buffer] of board.memRows as [string, number, number, number, string, string, string, string, string, number, number, string][]) {
    const buf = new Uint8Array(64);
    for (let i = 0; i < 64; i++) buf[i] = (pat + i) & 255;
    const mem: PieMem = {
      load8: (a) => buf[a - B]!,
      store8: (a, v) => { buf[a - B] = v; },
      access: () => {},
    };
    const s = pieState();
    s.q.set(Buffer.from(q0in, 'hex'), 0);
    s.q.set(Buffer.from(q1in, 'hex'), 16);
    const x = new Int32Array(32);
    x[X.a2] = B + offset;
    x[X.a3] = xv;
    for (const l of lines(op)) pieExec(s, x, l.name, l.args, mem);
    const what = `${op} at +${offset}`;
    assert.equal(hex(s.q.subarray(0, 16)), q0, what);
    assert.equal(hex(s.q.subarray(16, 32)), q1, what);
    assert.equal(hex(s.q.subarray(32, 48)), q2, what);
    assert.equal(x[X.a2]! - B - offset, regDelta, what);
    assert.equal(s.sarBytes, sarBytes, what);
    assert.equal(hex(buf), buffer, what);
  }
});

// ------------------------------------------------------------------ the emulator and the cycle model
const BASE = 0x40000000, DATA = 0x48000000;
function machine(code: Inst[], pie = true) {
  const e = assemble([{ name: 'f', code: [...code, { op: 'ret' }] }], { base: BASE });
  const m = new Machine({ pie });
  m.map('code', BASE, e.bytes, 'rx');
  m.map('data', DATA, 0x1000, 'rw');
  m.map('stack', 0x4ff00000, 0x1000, 'rw');
  return m;
}

test('the emulator runs PIE with `pie: true` only: an unaligned 16-byte copy plus one, lane moves', () => {
  const code: Inst[] = [
    { op: 'li', rd: X.a2, imm: DATA + 5 },
    { op: 'esp.ld.128.usar.ip', args: [0, X.a2, 16] },
    { op: 'esp.vld.128.ip', args: [1, X.a2, -16] },
    { op: 'esp.src.q', args: [2, 0, 1] }, // the 16 bytes at DATA + 5
    { op: 'li', rd: X.a3, imm: 1 },
    { op: 'esp.zero.q', args: [3] },
    { op: 'esp.vsadds.u8', args: [3, 3, X.a3] }, // all ones
    { op: 'esp.vadd.u8', args: [2, 2, 3] },
    { op: 'li', rd: X.a4, imm: DATA + 0x103 },
    { op: 'esp.vst.128.ip', args: [2, X.a4, 0] }, // stores are exact at any address
    { op: 'esp.movi.32.a', args: [2, X.a0, 3] },
  ];
  const m = machine(code);
  const init = new Uint8Array(64).map((_, i) => i);
  m.write(DATA, init);
  const r = m.call(BASE, [], { sp: 0x4ff01000 });
  assert.equal(r.reason, 'return');
  const got = m.read(DATA + 0x103, 16);
  assert.deepEqual([...got], Array.from({ length: 16 }, (_, i) => i + 6));
  assert.equal(m.x[X.a0]! >>> 0, 0x15141312);
  assert.equal(m.pie!.sarBytes, 5);
  assert.throws(() => machine(code, false).call(BASE, [], { sp: 0x4ff01000 }), /illegal instruction/);
});

/** the model's cycles per iteration of a loop of `body`: the difference of 200 and 100 iterations, so the first
 *  iteration's cache misses and predictor warm-up cancel */
function loopCycles(body: Inst[]): number {
  return loopRun(body, 200) - loopRun(body, 100);
}
function loopRun(body: Inst[], iters: number): number {
  const m = machine([
    { op: 'li', rd: X.a2, imm: DATA },
    { op: 'li', rd: X.s8, imm: DATA + 64 },
    { op: 'li', rd: X.t1, imm: iters },
    { label: 'loop' } as unknown as Inst,
    ...body,
    { op: 'addi', rd: X.t1, rs1: X.t1, imm: -1 },
    { op: 'bnez', rs1: X.t1, target: 'loop' },
  ]);
  const cm = new CycleModel(m, P4_V1);
  const a = cm.counters();
  const r = cm.call(BASE, [], { sp: 0x4ff01000 });
  assert.equal(r.reason, 'return');
  return diffCounters(cm.counters(), a).cycles;
}

test('the cycle model charges PIE as measured on the board', () => {
  const rep = (n: number, f: (i: number) => Inst[]) => Array.from({ length: n }, (_, i) => f(i)).flat();
  const addi = loopCycles(rep(8, () => [{ op: 'addi', rd: X.a5, rs1: X.a5, imm: 1 }]));
  const round = (v: number) => Math.round(v * 1e6) / 1e6; // the model's cycles are sums of float costs
  const per = (c: number, n: number) => round((c - addi) / 100 / n); // extra cycles per copy of the body, beyond 1 per instruction
  // one issue slot each, dependent or not (like addi)
  assert.equal(per(loopCycles(rep(8, (i) => [{ op: 'esp.vadd.s32', args: [4 + (i % 4), 0, 1] }])), 8), 0);
  assert.equal(per(loopCycles(rep(8, () => [{ op: 'esp.vadd.s32', args: [2, 2, 1] }])), 8), 0);
  // multiplies: latency 2 (a chain of 8 stalls 7 times per iteration: the loop's addi and bnez sit between the
  // last multiply and the next iteration's first)
  assert.equal(round((loopCycles(rep(8, () => [{ op: 'esp.vmul.s16', args: [2, 2, 1] }])) - addi) / 100), 7);
  // a load and its use: 1 stall; movi.32.a and an add of its result: 1 stall; movx.w.sar then vsl: none
  assert.equal(per(loopCycles(rep(4, () => [{ op: 'esp.vld.128.ip', args: [2, X.a2, 0] }, { op: 'esp.vadd.s32', args: [3, 2, 1] }])), 4), 1);
  assert.equal(per(loopCycles(rep(4, () => [{ op: 'esp.movi.32.a', args: [1, X.a3, 0] }, { op: 'add', rd: X.a4, rs1: X.a3, rs2: X.a3 }])), 4), 1);
  assert.equal(per(loopCycles(rep(4, () => [{ op: 'esp.movx.w.sar', args: [X.a3] }, { op: 'esp.vsl.32', args: [2, 0] }])), 4), 0);
  // a load of the 16 bytes just stored: 2 stalls, PIE or scalar on either side; elsewhere: none
  assert.equal(per(loopCycles(rep(4, () => [{ op: 'esp.vst.128.ip', args: [1, X.a2, 0] }, { op: 'esp.vld.128.ip', args: [2, X.a2, 0] }])), 4), 2);
  assert.equal(per(loopCycles(rep(4, () => [{ op: 'esp.vst.128.ip', args: [1, X.a2, 0] }, { op: 'lw', rd: X.a3, rs1: X.a2, imm: 4 }])), 4), 2);
  assert.equal(per(loopCycles(rep(4, () => [{ op: 'sw', rs2: X.a3, rs1: X.a2, imm: 12 }, { op: 'esp.vld.128.ip', args: [2, X.a2, 0] }])), 4), 2);
  assert.equal(per(loopCycles(rep(4, () => [{ op: 'esp.vst.128.ip', args: [1, X.a2, 0] }, { op: 'esp.vld.128.ip', args: [2, X.s8, 0] }])), 4), 0);
  // the registers the model tracks
  assert.deepEqual(pieRegs('esp.vld.128.ip', [2, X.a2, 16]), { srcs: [X.a2], dsts: [34, X.a2], lat: [2, 1], mem: 1, bytes: 16 });
  assert.deepEqual(pieRegs('esp.vmul.s32.s16xs16', [0, 1, 2, 3]), { srcs: [34, 35], dsts: [32, 33], lat: [2, 2], mem: 0, bytes: 0 });
});

test('the cycle model: a PIE store across a cache line touches both lines, and a load of its bytes waits', () => {
  // vst.128 at DATA + 0x3c writes 0x3c..0x4b, the end of one 64-byte line and the start of the next (stores are not
  // rounded down). Both lines miss and become dirty; the load from the second line right after hits, and waits as a
  // load of bytes the previous instruction stored does. (PR #9 review: only the first line was modeled.)
  const m = machine([
    { op: 'li', rd: X.a4, imm: DATA + 0x3c },
    { op: 'esp.vst.128.ip', args: [0, X.a4, 0] },
    { op: 'lw', rd: X.a5, rs1: X.a4, imm: 4 },
  ]);
  const cm = new CycleModel(m, P4_V1);
  const r = cm.call(BASE, [], { sp: 0x4ff01000 });
  assert.equal(r.reason, 'return');
  const c = cm.counters();
  assert.equal(c.mem.l1dAcc, 3);
  assert.deepEqual(c.l1d, { hits: 1, misses: 2 });
  assert.equal(c.ev['s.psram'], 2);
  assert.equal(c.ev['hz.other'], 1);
  assert.equal(pieRegs('esp.vst.128.ip', [0, X.a4, 0]).bytes, 16);
  assert.equal(pieRegs('esp.vst.l.64.ip', [0, X.a4, 0]).bytes, 8);
  assert.equal(pieRegs('esp.vadd.s32', [2, 0, 1]).bytes, 0);
});
