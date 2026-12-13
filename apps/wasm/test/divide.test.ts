// Division by constants on the engines (CTK-JS-017 design-doc/01 §5.4): Wasm functions `x op d` for i32 and i64,
// translated to mid and simplified (packages/mid's opt/divide.ts makes the multiplications, i64.mulh_u and i64.mulh_s
// for i64), then run natively (this machine's backend: x86-64's mul/imul, AArch64's umulh/smulh), as Wasm on node's
// engine (legalizeMid's expansion of the high multiplies) and on the RV32 emulator (the same expansion, then RV32's i64
// legalization: mul and mulhu per 32 × 32 product). Every result is BigInt's. packages/mid's test/divide.test.ts runs the
// full table of divisors on the interpreter; this one a share of it, with the magic numbers' special forms: unsigned
// ones of w + 1 bits (7, 641), signed ones at or above 2^(w−1) (7 as i32), a negative divisor, one above half the
// unsigned range.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { simplifyFunction } from '@go-go-golems/ctk-mid';
import type { MidIR, WasmModule } from '@go-go-golems/ctk-mid';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { compileRv32Mid, EmuRuntime } from '@go-go-golems/ctk-backend/rv32';
import { compileMid } from '@go-go-golems/ctk-backend';
import { decode } from '../src/binary.ts';
import { validate } from '../src/validate.ts';
import { translate } from '../src/translate.ts';
import { WASM2 } from '@go-go-golems/ctk-mid';
import { buildHost, buildRuntime, compileToSo } from '@go-go-golems/ctk-run/native';
import { I, wasm } from './asm.ts';
import { testOut } from './out.ts';

type W = 'i32' | 'i64';
const OPCODE: Record<string, number> = {
  'i32.div_s': 0x6d, 'i32.div_u': 0x6e, 'i32.rem_s': 0x6f, 'i32.rem_u': 0x70,
  'i64.div_s': 0x7f, 'i64.div_u': 0x80, 'i64.rem_s': 0x81, 'i64.rem_u': 0x82,
};
const OPS = ['div_u', 'div_s', 'rem_u', 'rem_s'];
const DIVISORS: Record<W, bigint[]> = {
  i32: [3n, 7n, 10n, 60n, 100n, 641n, 1000n, 3600000n, 0x7fffffffn, -7n, -10n, -0x7ffffffdn],
  i64: [3n, 7n, 10n, 60n, 100n, 641n, 1000n, 146096n, 10n ** 18n, (1n << 63n) - 1n, -7n, -10n, -0x7ffffffffffffffdn],
};

const funcs: { name: string; w: W; op: string; d: bigint }[] = [];
for (const w of ['i32', 'i64'] as W[]) for (const d of DIVISORS[w]) for (const op of OPS) funcs.push({ name: `${w}_${op}_${d}`, w, op, d });
const bytes = wasm({
  types: [
    [['i32'], ['i32']],
    [['i64'], ['i64']],
  ],
  funcs: funcs.map(f => ({ type: f.w === 'i32' ? 0 : 1, export: f.name, body: [[...I.get(0), ...(f.w === 'i32' ? I.i32(Number(f.d)) : I.i64(f.d)), OPCODE[`${f.w}.${f.op}`]!]] })),
  memory: 1,
});

/** the module in mid, each function simplified */
function simplified(): { m: WasmModule; ir: ModuleOf<MidIR> } {
  const m = decode(bytes, { features: WASM2 });
  validate(m, WASM2);
  const ir = translate(m, WASM2, { unwind: false });
  for (const f of ir.fns as any[]) simplifyFunction(f);
  return { m, ir };
}

function expected(w: W, op: string, x: bigint, d: bigint): bigint {
  const n = w === 'i32' ? 32 : 64;
  const [ux, ud, sx, sd] = [BigInt.asUintN(n, x), BigInt.asUintN(n, d), BigInt.asIntN(n, x), BigInt.asIntN(n, d)];
  const r = op === 'div_u' ? ux / ud : op === 'rem_u' ? ux % ud : op === 'div_s' ? sx / sd : sx % sd;
  return BigInt.asUintN(n, r);
}

/** the calls: each function on 0, ±1, the extremes, d's multiples and neighbours, seeded random operands */
const calls: { f: (typeof funcs)[number]; x: bigint }[] = [];
{
  let s = 0x9e3779b97f4a7c15n;
  const next = () => ((s ^= (s << 13n) & 0xffffffffffffffffn), (s ^= s >> 7n), (s ^= (s << 17n) & 0xffffffffffffffffn), s);
  for (const f of funcs) {
    const n = f.w === 'i32' ? 32 : 64;
    const min = -(1n << BigInt(n - 1));
    const ud = BigInt.asUintN(n, f.d);
    const top = (1n << BigInt(n)) - 1n;
    const q = top / ud;
    const xs = [0n, 1n, -1n, min, -min - 1n, f.d, f.d - 1n, f.d + 1n, -f.d, q * ud, q * ud - 1n, (q - 1n) * ud + 1n, ...Array.from({ length: 6 }, next)];
    for (const x of xs) calls.push({ f, x: BigInt.asUintN(n, x) });
  }
}

test('the division rule leaves no division by these constants, and makes high multiplies for i64', () => {
  const { ir } = simplified();
  const kinds = (ir.fns as any[]).flatMap(f => (f.values() as any[]).map(v => v.kind as string));
  assert.ok(!kinds.some(k => /\.(div|rem)_[su]$/.test(k)));
  assert.ok(kinds.includes('i64.mulh_u') && kinds.includes('i64.mulh_s'));
});

test('selection: x86-64 takes the high half from rdx after a one-operand mul or imul; AArch64 has umulh and smulh', () => {
  const lines = (target: 'x64' | 'a64') => {
    const { m, ir } = simplified();
    return compileMid(m, ir, { target, verify: true }).asm.split('\n').map(l => l.trim());
  };
  const x64 = lines('x64');
  assert.ok(x64.some(l => /^mul r(?!ax)\w+$/.test(l)) && x64.some(l => /^imul r(?!ax)\w+$/.test(l)), 'mul and imul with one operand');
  const a64 = lines('a64');
  assert.ok(a64.some(l => /^umulh x\d+, x\d+, x\d+$/.test(l)) && a64.some(l => /^smulh x\d+, x\d+, x\d+$/.test(l)), 'umulh and smulh');
});

test('natively (this machine\'s backend): every result is BigInt\'s', () => {
  const dir = testOut('divide');
  buildRuntime(dir);
  const host = buildHost(dir);
  const { m, ir } = simplified();
  const so = join(dir, 'divide.so');
  const c = compileToSo({ module: m, ir }, so, dir, { verify: true });
  // the high multiplies are selected, not expanded
  if (process.arch === 'x64') assert.match(c.asm, /\n\s*imul r\w+\n/), assert.match(c.asm, /\n\s*mul r\w+\n/);
  if (process.arch === 'arm64') assert.match(c.asm, /\bumulh\b/), assert.match(c.asm, /\bsmulh\b/);
  const hex = (s: string) => `x${Buffer.from(s).toString('hex')}`;
  const input = [`instantiate 0 ${so}`, ...calls.map(({ f, x }) => `invoke 0 ${hex(f.name)} ${x.toString(16)}`)].join('\n') + '\n';
  const p = spawnSync(host, [], { input, encoding: 'utf8', maxBuffer: 1 << 26 });
  const replies = p.stdout.split('\n');
  assert.equal(replies[0], 'ok');
  calls.forEach(({ f, x }, i) => {
    const n = f.w === 'i32' ? 32 : 64;
    const r = /^ok ([0-9a-f]+)$/.exec(replies[i + 1] ?? '');
    assert.ok(r, `${f.name}(${x}): ${replies[i + 1]}`);
    assert.equal(BigInt.asUintN(n, BigInt(`0x${r[1]}`)), expected(f.w, f.op, x, f.d), `${f.name}(${x})`);
  });
});

test('as Wasm on node\'s engine (the high multiplies expanded): every result is BigInt\'s', () => {
  const { m, ir } = simplified();
  const W = (globalThis as unknown as { WebAssembly: { Module: new (b: Uint8Array) => object; Instance: new (m: object) => { exports: Record<string, (x: number | bigint) => number | bigint> } } }).WebAssembly;
  const out = encode(emitModule(m, ir).module);
  const exports = new W.Instance(new W.Module(out)).exports;
  for (const { f, x } of calls) {
    const n = f.w === 'i32' ? 32 : 64;
    const r = exports[f.name]!(f.w === 'i32' ? Number(BigInt.asIntN(32, x)) : BigInt.asIntN(64, x));
    assert.equal(BigInt.asUintN(n, BigInt(r)), expected(f.w, f.op, x, f.d), `${f.name}(${x})`);
  }
});

test('on the RV32 emulator (the expansion, then mul and mulhu per product): every result is BigInt\'s', () => {
  const { m, ir } = simplified();
  const c = compileRv32Mid(m, ir, { verify: true });
  const ops = c.funcs.flatMap(fn => fn!.code.flatMap(l => ('op' in l && l.op ? [l.op] : [])));
  assert.ok(ops.includes('mulhu'), 'the high words of the 32 × 32 products');
  const rt = new EmuRuntime();
  const inst = rt.instantiate(c.image, () => undefined);
  for (const { f, x } of calls) {
    const e = inst.exports.get(f.name);
    assert.ok(e && e.kind === 'func');
    const n = f.w === 'i32' ? 32 : 64;
    assert.equal(BigInt.asUintN(n, rt.call(e.value as number, [x])[0]!), expected(f.w, f.op, x, f.d), `${f.name}(${x})`);
  }
});
