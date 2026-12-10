// generic.test.ts — the speculate-nothing policy (CTK-JS-002 design-doc/02). Its oracle at each stage is the stage before:
// a generic version in tjs, run on the toolkit's interpreter with its evals over host values, gives what the ign
// interpreter gives; the mid lowered from it, run through its boundary entry on mid's interpreter (before and after mid's
// optimizer), on WebAssembly and as native code, gives what tjs gives. Arguments are hand-picked and seeded random values
// of the number world: integers at the int32 bounds, fractions, numbers past int32, -0, NaN, the infinities and the four
// oddballs. Whole programs: every numbers-only corpus program prints node's output with every function but its top level
// compiled, on WebAssembly and natively.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { optimizeMid, verifyMid } from '@go-go-golems/ctk-mid';
import { NO_NATIVE, engineFor, fromBoundary, importProgram, lowerProgram, speculateGeneric, toBoundary, translate } from '../src/index.ts';
import type { CompiledProgram, EngineName, TjsIR } from '../src/index.ts';
import { NO_CAPTURE, PROGRAMS, fixture } from './corpus.ts';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture } from '../src/capture.ts';
import { interpret } from './interpret.ts';
import { SKIP, bounded } from './reference.ts';
import { numberWorldArgument, rng } from './rng.ts';

/** the programs whose every function but the top level is in the number world (design-doc/02 §2 and §8) */
export const NUMBERS_ONLY = ['bailouts.js', 'coverage.js', 'doubles.js', 'fib.js', 'gcd.js', 'mixed.js', 'nested.js', 'oddballs.js', 'overflow.js', 'sum.js'];

const ODD = [undefined, null, true, false];
/** hand-picked argument values: the oddballs, the int32 bounds, fractions, the special numbers */
const PICKED: unknown[] = [...ODD, 0, -0, 1, -1, 2, 7, 2147483647, -2147483648, 2147483648, 0.5, -2.5, 1e21, NaN, Infinity, -Infinity];

/** an outcome: the value, as Object.is compares it */
const same = (a: unknown, b: unknown): boolean => Object.is(a, b);
const show = (xs: unknown[]): string => xs.map(x => (Object.is(x, -0) ? '-0' : String(x))).join(', ');

function runTjs(tjs: ModuleOf<TjsIR>, name: string, args: unknown[]): unknown {
  const ctx = { call: (t: string, a: unknown[]): unknown => tjs.run(t, a, ctx) };
  return tjs.run(name, [undefined, undefined, ...args], ctx);
}

/** each program's generic versions, with the argument lists to try: hand-picked ones (each value in every position, the
 * others 3) and seeded random ones */
function argumentLists(arity: number, seed: number, random: number): unknown[][] {
  const lists: unknown[][] = [];
  for (const x of PICKED) for (let k = 0; k < Math.max(arity, 1); k++) lists.push(Array.from({ length: arity }, (_, i) => (i === k ? x : 3)));
  const r = rng(seed);
  for (let i = 0; i < random; i++) lists.push(Array.from({ length: arity }, () => numberWorldArgument(r)));
  return lists;
}

/** the ign interpreter's answer for each function and list it finished (bounded: loops and recursions it cuts are skipped) */
function references(program: string, tjs: ModuleOf<TjsIR>, seed: number, random: number): { name: string; args: unknown[]; want: unknown }[] {
  const ref = bounded(program, 3_000, 2_000);
  const out: { name: string; args: unknown[]; want: unknown }[] = [];
  for (const f of tjs.fns) {
    const arity = f.params.length - 2;
    for (const args of argumentLists(arity, seed + out.length, random)) {
      const want = ref.get(f.name)!(args);
      if (want !== SKIP) out.push({ name: f.name, args, want });
    }
  }
  return out;
}

test('generic versions in tjs give what the ign interpreter gives, for any arguments of the number world', () => {
  let functions = 0;
  let inputs = 0;
  for (const program of PROGRAMS) {
    const { tjs } = speculateGeneric(translate(importProgram(fixture(program).listing, fixture(program).source)).module);
    tjs.apply(tk.std.verifySSA);
    functions += tjs.fns.length;
    for (const { name, args, want } of references(program, tjs, 0x40, 60)) {
      inputs++;
      const got = runTjs(tjs, name, args);
      assert.ok(same(got, want), `${program} ${name}(${show(args)}): tjs ${String(got)}, the interpreter ${String(want)}`);
    }
  }
  if (process.env.CTK_JS_COVERAGE) console.log(`tjs against ign: ${functions} generic versions, ${inputs} inputs`);
  assert.equal(functions, COVERAGE.generic);
  assert.ok(inputs > 5000, `${inputs} inputs`);
});

/** call a generic version through its boundary entry on an engine */
const callEntry = (engine: ReturnType<typeof engineFor>, program: CompiledProgram, name: string, args: unknown[]): unknown => {
  const f = program.functions.get(name)!;
  const [kind, x] = engine.invoke(f.entry, args.flatMap(a => toBoundary(a)!));
  return fromBoundary(kind, x);
};

for (const optimize of [false, true])
  test(`generic versions${optimize ? " after mid's optimizer" : ''} on mid's interpreter, WebAssembly${optimize && !NO_NATIVE ? ' and native code' : ''} give what tjs gives`, () => {
    const engines: EngineName[] = ['mid', 'wasm', ...(optimize && !NO_NATIVE ? ['native' as const] : [])];
    for (const program of PROGRAMS) {
      const { module } = translate(importProgram(fixture(program).listing, fixture(program).source));
      const compiled = lowerProgram(module);
      if (!compiled.functions.size) continue;
      compiled.ir.apply(tk.std.verifySSA);
      compiled.ir.apply(verifyMid);
      if (optimize) optimizeMid(compiled.ir);
      // fewer random inputs on mid's interpreter, which runs every builtin call value by value
      const inputs = new Map(engines.map(e => [e, references(program, compiled.tjs.generic, 0x41, e === 'mid' ? 4 : 30)]));
      for (const engineName of engines) {
        const engine = engineFor(compiled, engineName);
        try {
          for (const { name, args } of inputs.get(engineName)!) {
            const want = runTjs(compiled.tjs.generic, name, args);
            const got = callEntry(engine, compiled, name, args);
            assert.ok(same(got, want), `${program} ${name}(${show(args)}) on ${engineName}${optimize ? ', optimized' : ''}: ${String(got)}, tjs ${String(want)}`);
          }
        } finally {
          engine.close();
        }
      }
    }
  });

for (const [engine, skip] of [['wasm', false], ['native', NO_NATIVE]] as [EngineName, string | false][])
  test(`the numbers-only programs print node's output with every function but the top level compiled (${engine})`, { skip }, () => {
    for (const program of NUMBERS_ONLY) {
      const { out, runtime, tier } = interpret(fixture(program).listing, engine, undefined, { source: fixture(program).source });
      assert.equal(out, fixture(program).stdout, program);
      const { module } = translate(importProgram(fixture(program).listing, fixture(program).source));
      // every function but the top level has a generic version, and the interpreter ran none of them
      assert.deepEqual([...module.fns.map(f => f.name)].filter(n => !tier!.program.functions.has(n)), ['main'], program);
      assert.deepEqual([...runtime.calls.keys()], ['main'], `${program}: interpreted ${[...runtime.calls.keys()]}`);
      assert.equal(runtime.bailouts, 0, program);
      assert.ok(runtime.compiledCalls > 0, program);
    }
  });

test('with int32 versions off (whole programs, design-doc/02 §4.9), the generic versions alone run every numbers-only program', () => {
  for (const program of NUMBERS_ONLY) {
    const { out, runtime, tier } = interpret(fixture(program).listing, 'wasm', undefined, { int32: false, source: fixture(program).source });
    assert.equal(out, fixture(program).stdout, program);
    assert.ok([...tier!.program.functions.values()].every(f => f.int32 === null), program);
    assert.ok(!tier!.program.names.some(n => n.endsWith('#int32')), program);
    assert.deepEqual([tier!.stats.int32Calls, runtime.bailouts, [...runtime.calls.keys()]], [0, 0, ['main']], program);
    assert.equal(tier!.stats.genericCalls, runtime.compiledCalls, program);
    tier!.close();
  }
});

/** how each corpus function is compiled: int32 and generic, generic only, or refused */
function coverage(): { int32: number; generic: number; refused: number; functions: number; reasons: Map<string, number> } {
  const c = { int32: 0, generic: 0, refused: 0, functions: 0, reasons: new Map<string, number>() };
  for (const program of PROGRAMS) {
    const { module } = translate(importProgram(fixture(program).listing, fixture(program).source));
    const p = lowerProgram(module);
    for (const f of module.fns) {
      c.functions++;
      const compiled = p.functions.get(f.name);
      if (compiled?.int32) c.int32++;
      if (compiled) c.generic++;
      else {
        c.refused++;
        // the reason's kind: the op named, without positions
        const why = p.rejected.generic.get(f.name)!.replace(/^\S+@\d+ [^:]*: /, '');
        c.reasons.set(why, (c.reasons.get(why) ?? 0) + 1);
      }
    }
  }
  return c;
}

test('a function with no return still returns what its policy returns: its entry is well-typed (review of PR #40)', { skip: NO_CAPTURE }, () => {
  // spin never returns, so its tjs has no `ret`; node compiles it only when asked (%PrepareFunctionForOptimization).
  // Its generic version used to be declared as returning i32 (from the empty set of its returns), and spin#entry,
  // which passes the result on as a tagged value, did not validate as Wasm: "i64.and[0] expected type i64, found
  // local.tee of type i32". mid's optimizer hid it by inlining the loop, so the module is built unoptimized here.
  const dir = mkdtempSync(join(tmpdir(), 'ctk-js-spin-'));
  const file = join(dir, 'spin.js');
  writeFileSync(file, 'function spin(x) { for (;;) { x = x + 1; } }\n%PrepareFunctionForOptimization(spin);\nfunction scale(a) { return a * 3; }\nconsole.log(scale(3));\n');
  const { module } = translate(importProgram(capture(file).listing));
  for (const int32 of [true, false]) {
    const program = lowerProgram(module, { int32 });
    assert.ok(program.functions.has('spin'), 'spin is compiled');
    assert.deepEqual(program.module.sig('spin').results, [program.module.tagged]);
    const engine = engineFor(program, 'wasm');
    const [kind, x] = engine.invoke(program.functions.get('scale')!.entry, [0, 3]);
    assert.equal(fromBoundary(kind, x), 9);
    engine.close();
  }
});

test('coverage of the corpus: functions with an int32 version, with a generic version, refused', () => {
  const c = coverage();
  if (process.env.CTK_JS_COVERAGE) console.log(c);
  // every function with an int32 version has a generic one; the counts change with the corpus and the policies
  assert.ok(c.int32 <= c.generic);
  assert.deepEqual([c.functions, c.int32, c.generic, c.refused], [c.functions, c.int32, c.generic, c.functions - c.generic]);
  assert.deepEqual([c.functions, c.int32, c.generic], [COVERAGE.functions, COVERAGE.int32, COVERAGE.generic]);
});

/** the corpus's coverage when this test was written; a change of the corpus or of a policy changes it (CTK-JS-013:
 * numbers.js, 294/70/98 before; CTK-JS-014: profiles.js, 320/77/108 before) */
const COVERAGE = { functions: 339, int32: 86, generic: 117 };
