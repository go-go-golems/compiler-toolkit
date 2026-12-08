// RV32 legalization, differentially: every numeric op of mid, alone in a function, is legalized and run on
// edge values and random values, and must give what the original op gives (the same bits, the same trap). The spec
// suite runs the passes on whole modules (`npm run spec:rv32`, and rv32-spec.test.ts for a part of it); this test
// reaches the corners it misses (a wrong word in a variable i64 shift passed the whole suite).
//
// NaN results: where the original gives a NaN from arithmetic, the legalized op may give another NaN that Wasm allows
// (canonical when every NaN operand is canonical, else arithmetic); bit operations (neg, abs, copysign, reinterpret)
// must keep every bit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { Mid, BINARY, Trap, UNARY, f32bits, f64bits, isNaN32, isNaN64, SIGS, CHECK_OPT_OPS, MID_ONLY_OPS } from '@go-go-golems/ctk-mid';
import type { FuncType, ValType } from '@go-go-golems/ctk-mid';
import { LegalModule } from '../src/rv32/engine.ts';
import { LEGAL_OPS, legalize, WasmRv32, I64_CASES, V128_CASES, F64_CASES, BIT_FIXES, DIV_FIXES, F32_FIXES, HELPERS } from '@go-go-golems/ctk-backend/rv32';

// a deterministic generator (xorshift32), so a failure is reproducible
let seed = 0x9e3779b9;
const rnd = (): number => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed >>> 0;
};
const rnd64 = (): bigint => (BigInt(rnd()) << 32n) | BigInt(rnd());

const f32b = (x: number) => f32bits(Math.fround(x));
const EDGES: Record<string, unknown[]> = {
  i32: [0, 1, -1, 2, 7, 31, 32, 33, 63, 64, 65, 0x7fffffff, -0x80000000, -2, 0x12345678, 0x80000001 | 0, 0xffff, 0x10000],
  i64: [
    0n, 1n, -1n, 2n, 31n, 32n, 33n, 63n, 64n, 65n, 0x7fffffffn, 0x80000000n, 0xffffffffn, 0x100000000n, -0x80000000n,
    -0x100000000n, (1n << 63n) - 1n, -(1n << 63n), 0x123456789abcdef0n, -0x123456789abcdef0n, 1n << 62n, -3n,
  ],
  f32: [
    0, 0x80000000, f32b(1), f32b(-1), f32b(0.5), f32b(-0.5), f32b(1.5), f32b(-1.5), f32b(2.5), f32b(-2.5), f32b(0.49999997),
    f32b(-0.4), 0x7f800000, 0xff800000, 0x7fc00000, 0xffc00000, 0x7fa00000, 0x7f800001, 0xffffffff, 0x7f7fffff, 0x00800000,
    1, 0x80000001, f32b(2 ** 23), f32b(-(2 ** 23)), f32b(2 ** 23 - 0.5), f32b(2 ** 31), f32b(-(2 ** 31)), f32b(2 ** 32),
    f32b(4294967040), f32b(2147483520), f32b(2 ** 63), f32b(-(2 ** 63)), f32b(2 ** 64), f32b(-0.99999994), f32b(-1.0000001),
    f32b(3e38), f32b(-1e-40),
  ],
  f64: [
    0n, 0x8000000000000000n, f64bits(1), f64bits(-1), f64bits(0.5), f64bits(-0.5), f64bits(1.5), f64bits(2.5),
    f64bits(-2.5), f64bits(-0.4), 0x7ff0000000000000n, 0xfff0000000000000n, 0x7ff8000000000000n, 0xfff8000000000000n,
    0x7ff4000000000000n, 0x7ff0000000000001n, 0xffffffffffffffffn, 0x7fefffffffffffffn, 1n, 0x8000000000000001n,
    f64bits(2 ** 31), f64bits(-(2 ** 31)), f64bits(2 ** 31 - 0.5), f64bits(-2147483648.9), f64bits(-2147483649),
    f64bits(2 ** 32), f64bits(2 ** 32 - 0.5), f64bits(-0.9999999), f64bits(-1), f64bits(2 ** 63), f64bits(-(2 ** 63)),
    f64bits(2 ** 64), f64bits(9223372036854774784), f64bits(1e300), f64bits(-1e-310), f64bits(4503599627370497.5),
  ],
};
const random: Record<string, () => unknown> = {
  i32: () => rnd() | 0,
  i64: () => BigInt.asIntN(64, rnd64()),
  // floats: random bits, and random values of moderate magnitude (the interesting range of conversions)
  f32: () => (rnd() & 1 ? rnd() : f32b(((rnd() | 0) / 2 ** 31) * 2 ** (rnd() % 70))),
  f64: () => (rnd() & 1 ? rnd64() : f64bits(((rnd() | 0) / 2 ** 31) * 2 ** (rnd() % 70))),
};
const BITWISE = /\.(neg|abs|copysign|reinterpret_\w+)$/;

/** a module of mid with one function: f(params) = op(params…), or op(x, const) */
function single(op: string, constArg?: unknown): { mod: any; type: FuncType } {
  const sig = SIGS.get(op)!;
  const params = constArg === undefined ? sig.params : sig.params.slice(0, 1);
  const type: FuncType = { params: params as ValType[], results: sig.results as ValType[] };
  const mod = Mid.module();
  Object.assign(mod.meta, { fnNames: ['f'], funcTypes: [type], types: [type], imports: 0, globals: [], tables: [] });
  const fn = mod.fn(
    'f',
    params.map(() => null),
    (b: any, ...ps: AnyValue[]) => {
      const args = constArg === undefined ? ps : [ps[0], b[`${sig.params[1]}.const`](constArg)];
      b.ret(b[op](...args));
    },
  );
  Object.assign(fn.meta, { index: 0, params: type.params, results: type.results, locals: [] });
  return { mod, type };
}

type Outcome = { value: unknown } | { trap: string };
function outcome(f: () => unknown[]): Outcome {
  try {
    return { value: f()[0] };
  } catch (e) {
    if (e instanceof Trap) return { trap: e.message };
    throw e;
  }
}
/** whether a NaN result is one Wasm allows for these operands */
function allowedNaN(t: string, actual: unknown, args: unknown[], argTypes: string[]): boolean {
  const canonicalInputs = args.every((a, i) =>
    argTypes[i] === 'f32'
      ? !isNaN32(a as number) || ((a as number) & 0x7fffffff) === 0x7fc00000
      : argTypes[i] === 'f64'
        ? !isNaN64(a as bigint) || ((a as bigint) & 0x7fffffffffffffffn) === 0x7ff8000000000000n
        : true,
  );
  if (t === 'f32') {
    const a = actual as number;
    return canonicalInputs ? (a & 0x7fffffff) === 0x7fc00000 : isNaN32(a) && (a & 0x00400000) !== 0;
  }
  const a = actual as bigint;
  return canonicalInputs ? (a & 0x7fffffffffffffffn) === 0x7ff8000000000000n : isNaN64(a) && (a & 0x0008000000000000n) !== 0n;
}
function check(op: string, inputs: unknown[][], constArg?: unknown, zbb = false): number {
  const { mod, type } = single(op, constArg);
  const legal = new LegalModule(legalize(mod, { zbb }));
  const t = type.results[0];
  let n = 0;
  for (const args of inputs) {
    const all = constArg === undefined ? args : [args[0], constArg];
    const want = outcome(() => mod.run('f', args, {}));
    const got = outcome(() => legal.run('f', args, {}));
    const show = `${op}(${all.map(String).join(', ')})`;
    if ('trap' in want) assert.deepEqual(got, want, show);
    else {
      assert.ok('value' in got, `${show}: trapped "${(got as { trap: string }).trap}", expected ${String(want.value)}`);
      const nan = t === 'f32' ? isNaN32(want.value as number) : t === 'f64' ? isNaN64(want.value as bigint) : false;
      if (got.value !== want.value && !(nan && !BITWISE.test(op) && allowedNaN(t, got.value, all, SIGS.get(op)!.params)))
        assert.fail(`${show} = ${String(got.value)}, expected ${String(want.value)}`);
    }
    n++;
  }
  return n;
}
function inputsFor(types: readonly string[], randomCount: number): unknown[][] {
  if (types.length === 1) return [...EDGES[types[0]].map(x => [x]), ...Array.from({ length: randomCount }, () => [random[types[0]]()])];
  const [a, b] = types;
  const out: unknown[][] = [];
  for (const x of EDGES[a]) for (const y of EDGES[b]) out.push([x, y]);
  for (let i = 0; i < randomCount; i++) out.push([random[a](), random[b]()]);
  // mixed: an edge value with a random one
  for (let i = 0; i < randomCount; i++) out.push([EDGES[a][rnd() % EDGES[a].length], random[b]()]);
  return out;
}

test('every numeric op of mid gives the same results after legalization', () => {
  let count = 0;
  for (const op of Object.keys(UNARY)) count += check(op, inputsFor(SIGS.get(op)!.params, 300));
  for (const op of Object.keys(BINARY)) count += check(op, inputsFor(SIGS.get(op)!.params, 150));
  assert.ok(count > 50000, `${count} cases`);
});

test('with Zbb, bit counts stay instructions and give the same results', () => {
  for (const op of ['i32.clz', 'i32.ctz', 'i32.popcnt', 'i64.clz', 'i64.ctz', 'i64.popcnt']) {
    check(op, inputsFor(SIGS.get(op)!.params, 100), undefined, true);
    assert.deepEqual(legalize(single(op).mod, { zbb: true }).fn('f').values('helper'), [], op);
  }
});

test('i64 shifts and rotations by every constant count', () => {
  for (const op of ['i64.shl', 'i64.shr_s', 'i64.shr_u', 'i64.rotl', 'i64.rotr'])
    for (let k = 0n; k < 70n; k++) check(op, inputsFor(['i64'], 30), k === 69n ? -1n : k);
});

test('the legalized module has no i64 or f64 value, and only legal ops', () => {
  for (const op of [...Object.keys(UNARY), ...Object.keys(BINARY)]) {
    const m = legalize(single(op).mod);
    for (const v of m.fn('f').values() as AnyValue[]) {
      assert.ok(LEGAL_OPS.has(v.kind), `${op}: ${v.kind}`);
      assert.ok(v.type !== 'i64' && v.type !== 'f64', `${op}: ${v.kind} has type ${v.type}`);
    }
  }
});

/** mid's exception-handling ops (ir.ts `eh.*`): a module that has one is refused by the RV32 backend */
const EH_OPS = [
  'eh.begin', 'eh.arg_i32', 'eh.arg_i64', 'eh.arg_ref', 'eh.go', 'eh.throw_ref', 'eh.pending', 'eh.take', 'eh.tag_of',
  'eh.tag_id', 'eh.get_i32', 'eh.get_i64', 'eh.get_ref',
];

test('every op of wasm-rv32 is legal, or legalized by a pass', () => {
  const replaced = new Set([
    ...Object.keys(I64_CASES),
    ...Object.keys(F64_CASES),
    ...Object.keys(F32_FIXES),
    ...Object.keys(DIV_FIXES),
    ...Object.keys(BIT_FIXES),
    // done by the engine of the split passes (split.ts) for i64 and f64
    'i64.const', 'f64.const', 'i64.load', 'f64.load', 'i64.store', 'f64.store',
    // made only by the bounds-check optimization (opt/checks.ts), which the RV32 pipeline does not run yet
    ...CHECK_OPT_OPS,
    // SIMD: the v128 pass (rv32/legal/v128.ts) lowers every SIMD op into i32, i64, f32 and f64 ops (CTK-009 S3)
    ...Object.keys(V128_CASES),
    // mid's own ops (pointers, symbols, frames): legalizeMid removes them before the RV32 pipeline starts
    ...MID_ONLY_OPS,
    // exception handling (CTK-032): out of the RV32 backend's scope; compileRv32Image refuses such a module
    ...EH_OPS,
  ]);
  const forgotten = WasmRv32.opNames.filter(n => !LEGAL_OPS.has(n) && !replaced.has(n));
  assert.deepEqual(forgotten, []);
  for (const op of LEGAL_OPS) assert.ok(WasmRv32.ops.has(op), `legal op ${op} is not in wasm-rv32`);
});

test('every helper the passes call is in the helper table', () => {
  const used = new Set<string>();
  for (const op of [...Object.keys(UNARY), ...Object.keys(BINARY)])
    for (const v of legalize(single(op).mod).fn('f').values('helper') as AnyValue[]) used.add(v.attrs.sym);
  for (const s of used) assert.ok(HELPERS[s], s);
  assert.ok(used.size >= 30, [...used].join(' '));
});

test('a legalized function is well-formed SSA, and its values record the pass that made them', () => {
  // the split passes rebuild every function, so a value records the last rebuild (no origin across a rebuild yet)
  const m = legalize(single('i64.mul').mod, { upTo: 'i64' });
  m.apply(tk.std.verifySSA);
  assert.deepEqual((m.fn('f').values('rv.mulhu')[0] as AnyValue).history(), ['created by rv32-i64']);
  const n = legalize(single('f32.min').mod);
  n.apply(tk.std.verifySSA);
  assert.deepEqual((n.fn('f').values('rv.fmin.s')[0] as AnyValue).history(), ['created by rv32-f32']);
});

test('constants that need lui leave call-free loops for the preheader; small ones stay', async () => {
  const { compile } = await import('../src/runtime.ts');
  const { prepareRv32, afterLegalize } = await import('@go-go-golems/ctk-backend/rv32');
  const { I, wasm } = await import('./asm.ts');
  // f(n): s = 0; i = 0; do { s = s * 0x9e3779b9 + 7 + i; i++ } while (i != n); return s
  const body = [
    ...I.loop(),
    ...I.get(2), ...I.i32(0x9e3779b9 | 0), ...I['i32.mul'], ...I.i32(7), ...I['i32.add'], ...I.get(1), ...I['i32.add'], ...I.set(2),
    ...I.get(1), ...I.i32(1), ...I['i32.add'], ...I.tee(1), ...I.get(0), ...I['i32.ne'], ...I.br_if(0),
    ...I.end, ...I.get(2),
  ];
  const bytes = wasm({ types: [[['i32'], ['i32']]], funcs: [{ type: 0, locals: ['i32', 'i32'], export: 'f', body: [body] }] });
  const where = (prepare: { hoist: boolean }) => {
    const c = compile(bytes);
    prepareRv32(c.ir, prepare);
    const legal = legalize(c.ir);
    afterLegalize(legal, prepare);
    legal.apply(tk.std.verifySSA);
    const f = legal.fns[0]!;
    const loops = tk.std.loops(f as any).all;
    const inLoop = (v: AnyValue) => loops.some(L => L.body.includes(v.block!));
    const big = f.values().filter(v => v.kind === 'i32.const' && v.attrs.value === (0x9e3779b9 | 0)) as AnyValue[];
    const small = f.values().filter(v => v.kind === 'i32.const' && v.attrs.value === 7) as AnyValue[];
    return { big: big.map(inLoop), small: small.map(inLoop) };
  };
  assert.deepEqual(where({ hoist: false }), { big: [true], small: [true] });
  assert.deepEqual(where({ hoist: true }), { big: [false], small: [true] });
});

test('inlining (mid opt/inline.ts): small calls and one level of recursion, same results and traps', async () => {
  const { compile } = await import('../src/runtime.ts');
  const { inlineCalls } = await import('@go-go-golems/ctk-mid');
  const { outcomes } = await import('./differential.ts');
  const { I, wasm } = await import('./asm.ts');
  const bytes = wasm({
    types: [[['i32'], ['i32', 'i32']], [['i32'], ['i32']]],
    funcs: [
      // 0 pair(x) = (x + 1, x * 2): two results
      { type: 0, body: [I.get(0), I.i32(1), I['i32.add'], I.get(0), I.i32(2), I['i32.mul']] },
      // 1 fib(n) = n < 2 ? n : fib(n - 1) + fib(n - 2): two calls to itself
      {
        type: 1, export: 'fib',
        body: [I.get(0), I.i32(2), I['i32.lt_s'], I.if('i32'), I.get(0), I.else,
          I.get(0), I.i32(1), I['i32.sub'], I.call(1), I.get(0), I.i32(2), I['i32.sub'], I.call(1), I['i32.add'], I.end],
      },
      // 2 use(x) = let (a, b) = pair(x) in a - b
      { type: 1, export: 'use', body: [I.get(0), I.call(0), I['i32.sub']] },
      // 3 dv(x) = 100 / x (traps for 0): inlined into 4
      { type: 1, body: [I.i32(100), I.get(0), I['i32.div_s']] },
      // 4 twice(x) = dv(x) + dv(x - 1)
      { type: 1, export: 'twice', body: [I.get(0), I.call(3), I.get(0), I.i32(1), I['i32.sub'], I.call(3), I['i32.add']] },
    ],
  });
  const calls: [string, number][] = [['fib', 0], ['fib', 1], ['fib', 2], ['fib', 15], ['use', 7], ['use', -3], ['twice', 5], ['twice', 1], ['twice', 0]];
  const reference = outcomes(compile(bytes), calls);
  assert.ok(reference.some(o => 'trap' in o));
  const c = compile(bytes);
  assert.deepEqual(inlineCalls(c.ir), { calls: 3, self: 2, always: 0, alwaysRefused: 0 });
  c.ir.apply(tk.std.verifySSA);
  assert.deepEqual(outcomes(c, calls), reference);
  assert.equal(c.ir.fns.find(f => f.name.includes('use') || f.meta.index === 2)!.values().filter(v => v.kind === 'call').length, 0);
});

test('inlining (mid opt/inline.ts): further levels of direct recursion, same results and traps', async () => {
  const { compile } = await import('../src/runtime.ts');
  const { inlineCalls } = await import('@go-go-golems/ctk-mid');
  const { outcomes } = await import('./differential.ts');
  const { I, wasm } = await import('./asm.ts');
  // fib(n) = n < 2 ? n : fib(n - 1) + fib(n - 2) (two calls to itself), and f(n) = n == 0 ? 0 : 100 / n + f(n - 1)
  // (one; for a negative n it recurses until the stack is exhausted, a trap)
  const bytes = wasm({
    types: [[['i32'], ['i32']]],
    funcs: [
      {
        type: 0, export: 'fib',
        body: [I.get(0), I.i32(2), I['i32.lt_s'], I.if('i32'), I.get(0), I.else,
          I.get(0), I.i32(1), I['i32.sub'], I.call(0), I.get(0), I.i32(2), I['i32.sub'], I.call(0), I['i32.add'], I.end],
      },
      {
        type: 0, export: 'f',
        body: [I.get(0), I['i32.eqz'], I.if('i32'), I.i32(0), I.else, I.i32(100), I.get(0), I['i32.div_s'],
          I.get(0), I.i32(1), I['i32.sub'], I.call(1), I['i32.add'], I.end],
      },
    ],
  });
  const calls: [string, number][] = [['fib', 0], ['fib', 1], ['fib', 2], ['fib', 3], ['fib', 15], ['f', 0], ['f', 1], ['f', 7], ['f', 30], ['f', -1]];
  const reference = outcomes(compile(bytes), calls);
  for (const [levels, self] of [[2, 2 + 4 + 1 + 1], [3, 2 + 4 + 8 + 1 + 1 + 1]] as const) {
    const c = compile(bytes);
    assert.deepEqual(inlineCalls(c.ir, { selfLevels: levels }), { calls: 0, self, always: 0, alwaysRefused: 0 });
    c.ir.apply(tk.std.verifySSA);
    assert.deepEqual(outcomes(c, calls), reference);
  }
});
