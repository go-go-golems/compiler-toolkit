// math.test.ts — runtime/math.rtq (CTK-JS-004 design-doc/01 §5.8) against node 22.23.5's Math, bit for bit, through
// the results math-node22.ts recorded (the host node may be newer, and V8 13 computes some functions differently;
// CTK-JS-004's scripts/02-math-against-node22.ts makes the fixture). math-probes.ts has the inputs and the probes:
//   - the explicit cases (special values and fdlibm's thresholds, pairs, int32 boundaries), each called as compiled code
//     calls Math.f (ProbeMathCall): every case on WebAssembly and native code; on mid's interpreter, which has no
//     call_indirect in this harness, a sample of the double operations themselves (ProbeMathCore);
//   - 10^5 generated doubles per function, run inside the engine and compared through the hash of the results
//     (ProbeMathHash): all of them on WebAssembly and native code, the first 100 on the interpreter;
//   - Math.random: node 22.23.5 --random-seed=42's sequence, the same in every fresh instance, in [0, 1);
//   - a whole program (math-program.js, captured by CTK-JS-004's scripts/03-capture-math-program.ts) that calls every
//     function through `Math`, reads the constants and lengths, and logs the ToNumber of each argument in order.
// Native code must give the x86-64 answers on AArch64 too: the fixture, recorded on x86-64, is the oracle everywhere.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';
import { buildHost, buildRuntime, compileToSo, hostTarget } from '@go-go-golems/ctk-run/native';
import { compileWhole, importProgram, runWhole, translate } from '../src/index.ts';
import type { WholeEngine } from '../src/index.ts';
import { ATTR } from '../src/image.ts';
import { MATH_OBJECT } from '../src/math.ts';
import { NATIVE_DIR, NO_NATIVE } from '@go-go-golems/ctk-run/instance';
import { onInterpreter, onWasm } from './image-harness.ts';
import type { ImageModule } from './image-harness.ts';
import { MATH_NODE22 } from './math-node22.ts';
import { HASHED, MATH_FUNCTIONS, bitsOf, doubleOf, explicitCases, hashSeed, mathModule } from './math-probes.ts';

const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
const built = mathModule();

const decode = (s: string): number[] => {
  const b = Buffer.from(s, 'base64');
  return [...new Float64Array(b.buffer, b.byteOffset, b.length / 8)];
};
const same = (got: number, want: number) => (Number.isNaN(want) ? Number.isNaN(got) : Object.is(got, want));
const show = (name: string, args: number[]) => `Math.${name}(${args.map(a => (Object.is(a, -0) ? '-0' : String(a))).join(', ')})`;

/** every explicit case with node 22.23.5's result */
const CASES: { name: string; args: number[]; want: number }[] = (() => {
  const seen = new Map<string, number>();
  return explicitCases().map(([name, args]) => {
    const i = seen.get(name) ?? 0;
    seen.set(name, i + 1);
    return { name, args, want: decode(MATH_NODE22.explicit[name])[i] };
  });
})();
const INDEX = new Map(MATH_FUNCTIONS.map(([n], i) => [n, i]));
const RANDOM = decode(MATH_NODE22.random);
const hashArgs = (i: number, count: number) => {
  const [, , , gx, gy] = HASHED[i];
  return [i, count, hashSeed(i), ...gx, ...(gy ?? [0, 0, 0])];
};
const wantHash = (name: string, count: number) => BigInt(`0x${MATH_NODE22.hashes[name][count]}`);

test("the Math object: node 22.23.5's functions, lengths and constants, with the specification's attributes", () => {
  const node22 =
    'abs:1 acos:1 acosh:1 asin:1 asinh:1 atan:1 atanh:1 atan2:2 ceil:1 cbrt:1 expm1:1 clz32:1 cos:1 cosh:1 exp:1 floor:1 fround:1 hypot:2 imul:2 log:1 log1p:1 log2:1 log10:1 max:2 min:2 pow:2 random:0 round:1 sign:1 sin:1 sinh:1 sqrt:1 tan:1 tanh:1 trunc:1 E:2.718281828459045 LN10:2.302585092994046 LN2:0.6931471805599453 LOG10E:0.4342944819032518 LOG2E:1.4426950408889634 PI:3.141592653589793 SQRT1_2:0.7071067811865476 SQRT2:1.4142135623730951';
  const ours = MATH_OBJECT.props.map(p => `${p.key}:${'fn' in p.value ? p.value.length : 'number' in p.value ? p.value.number : '?'}`).join(' ');
  assert.equal(ours, node22);
  for (const p of MATH_OBJECT.props) {
    if ('fn' in p.value) {
      assert.equal(p.attrs, ATTR.dontEnum, p.key);
      assert.equal(p.value.fn, `Math${p.key[0].toUpperCase()}${p.key.slice(1)}`);
    } else assert.equal(p.attrs, ATTR.readOnly | ATTR.dontEnum | ATTR.dontDelete, p.key);
  }
});

// ---------------------------------------------------------------- WebAssembly: everything
describe('Math on WebAssembly', () => {
  const run = onWasm(built);
  test('the explicit cases, called as compiled code calls Math.f: node 22.23.5 to the bit', () => {
    const bad: string[] = [];
    for (const { name, args, want } of CASES) {
      const got = run.call('ProbeMathCall', [INDEX.get(name)!, args.length, args[0] ?? 0, args[1] ?? 0]) as number;
      if (!same(got, want)) bad.push(`${show(name, args)}: ${got}, node 22.23.5 ${want}`);
    }
    assert.deepEqual(bad.slice(0, 20), [], `${bad.length} of ${CASES.length} differ`);
  });
  test('10^5 generated doubles per function: the hash of the results is node 22.23.5s', () => {
    const bad: string[] = [];
    HASHED.forEach(([name], i) => {
      const got = BigInt.asUintN(64, run.call('ProbeMathHash', hashArgs(i, 100000)) as bigint);
      if (got !== wantHash(name, 100000)) bad.push(name);
    });
    assert.deepEqual(bad, [], 'functions whose results differ (scripts/02-math-against-node22.ts names the inputs)');
  });
  test('Math.random: node 22.23.5 --random-seed=42, again in a fresh instance, in [0, 1)', () => {
    for (const r of [run, onWasm(built)]) {
      const got = RANDOM.map(() => r.call('ProbeMathCall', [INDEX.get('random')!, 0, 0, 0]) as number);
      assert.deepEqual(got, RANDOM);
    }
    assert.ok(RANDOM.every(x => x >= 0 && x < 1));
    assert.equal(new Set(RANDOM).size, RANDOM.length);
  });
});

// ---------------------------------------------------------------- mid's interpreter: a sample of the double operations
describe("Math's double operations on mid's interpreter (a sample)", () => {
  const run = onInterpreter(built);
  const core = new Map(HASHED.map(([name], i) => [name, i]));
  test('every fourth explicit case of each hashed function', () => {
    const step = CHECKS ? 8 : 4;
    const bad: string[] = [];
    CASES.filter(c => core.has(c.name) && c.args.length === HASHED[core.get(c.name)!][2])
      .filter((_, k) => k % step === 0)
      .forEach(({ name, args, want }) => {
        const got = doubleOf(run.call('ProbeMathCore', [core.get(name)!, bitsOf(args[0]), bitsOf(args[1] ?? 0)]) as bigint);
        if (!same(got, want)) bad.push(`${show(name, args)}: ${got}, node 22.23.5 ${want}`);
      });
    assert.deepEqual(bad, []);
  });
  test('the first 100 generated doubles of each function', () => {
    const bad: string[] = [];
    HASHED.forEach(([name], i) => {
      const got = BigInt.asUintN(64, run.call('ProbeMathHash', hashArgs(i, 100)) as bigint);
      if (got !== wantHash(name, 100)) bad.push(name);
    });
    assert.deepEqual(bad, []);
  });
});

// ---------------------------------------------------------------- native code: everything, in one host session
/** every call in one native host session; the results as bit patterns (an i64 result too) */
function nativeCalls(x: ImageModule, calls: [fn: string, args: number[]][]): bigint[] {
  const dir = NATIVE_DIR;
  mkdirSync(dir, { recursive: true });
  buildRuntime(dir);
  const host = buildHost(dir);
  const so = join(dir, `math-${process.pid}.so`);
  compileToSo({ module: x.module, ir: x.ir.clone() }, so, dir, { target: hostTarget() });
  const name = (n: string) => `x${Buffer.from(n).toString('hex')}`;
  const lines = [`instantiate 0 ${so}`];
  for (const [fn, args] of calls) {
    const types = x.m.sig(fn).params;
    lines.push(`invoke 0 ${name(fn)} ${args.map((v, k) => (types[k] === 'f64' ? bitsOf(v) : BigInt.asUintN(64, BigInt(v))).toString(16)).join(' ')}`);
  }
  const out = spawnSync(host, [], { input: lines.join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 26 }).stdout.trim().split('\n');
  assert.equal(out[0], 'ok', `the host did not load the module: ${out[0]}`);
  return out.slice(1).map((line, i) => {
    const m = /^ok ([0-9a-f]+)$/.exec(line);
    if (!m) throw new Error(`${calls[i][0]}(${calls[i][1]}): the host answered ${line}`);
    return BigInt(`0x${m[1]}`);
  });
}

describe(`Math on native code (${process.arch})`, { skip: NO_NATIVE }, () => {
  test('the explicit cases, 10^5 generated doubles per function, Math.random: node 22.23.5 on x86-64, to the bit', () => {
    const random = INDEX.get('random')!;
    const calls: [string, number[]][] = [
      ...CASES.map(({ name, args }): [string, number[]] => ['ProbeMathCall', [INDEX.get(name)!, args.length, args[0] ?? 0, args[1] ?? 0]]),
      ...HASHED.map((_, i): [string, number[]] => ['ProbeMathHash', hashArgs(i, 100000)]),
      ...RANDOM.map((): [string, number[]] => ['ProbeMathCall', [random, 0, 0, 0]]),
    ];
    const out = nativeCalls(built, calls);
    const bad: string[] = [];
    CASES.forEach(({ name, args, want }, i) => {
      const got = doubleOf(out[i]);
      if (!same(got, want)) bad.push(`${show(name, args)}: ${got}, node 22.23.5 ${want}`);
    });
    HASHED.forEach(([name], i) => {
      if (out[CASES.length + i] !== wantHash(name, 100000)) bad.push(`${name}: the hash of 10^5 results differs`);
    });
    RANDOM.forEach((want, i) => {
      const got = doubleOf(out[CASES.length + HASHED.length + i]);
      if (!Object.is(got, want)) bad.push(`Math.random() #${i}: ${got}, node 22.23.5 --random-seed=42 ${want}`);
    });
    assert.deepEqual(bad.slice(0, 20), [], `${bad.length} differ`);
  });
});

// ---------------------------------------------------------------- a whole program
test("math-program.js compiles whole and prints node 22.23.5's output on mid's interpreter, WebAssembly and native code", () => {
  const read = (ext: string) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), `math-program.${ext}`), 'utf8');
  const { module, skipped } = translate(importProgram(read('listing'), read('js')));
  assert.deepEqual(skipped.map(s => s.error.message), []);
  const p = compileWhole(module);
  assert.deepEqual([...p.rejected], [], 'every function compiles');
  // under TK_CHECKS, WebAssembly alone: any engine runs the runtime's checks, and mid's interpreter is the slow one
  const engines: WholeEngine[] = CHECKS ? ['wasm'] : ['mid', 'wasm', ...(NO_NATIVE ? [] : ['native' as const])];
  for (const e of engines) {
    const r = runWhole(p, e);
    assert.equal(r.stderr, '', `${e}: standard error`);
    assert.equal(r.stdout, read('stdout'), `${e}: standard output`);
    assert.equal(r.code, 0, `${e}: exit status`);
  }
});
