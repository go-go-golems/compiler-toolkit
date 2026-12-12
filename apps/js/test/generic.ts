// generic.ts — what the tests of the speculate-nothing policy (CTK-JS-002 design-doc/02) share: the argument lists of
// the number world, the ign interpreter's answers, a generic version run on tjs's interpreter and through its boundary
// entry, the tests of the engines and of the numbers-only programs, the corpus's coverage. Its oracle at each stage is
// the stage before: a generic version in tjs, run on the toolkit's interpreter with its evals over host values, gives
// what the ign interpreter gives; the mid lowered from it, run through its boundary entry on mid's interpreter (before
// and after mid's optimizer), on WebAssembly and as native code, gives what tjs gives. Arguments are hand-picked and
// seeded random values of the number world: integers at the int32 bounds, fractions, numbers past int32, -0, NaN, the
// infinities and the four oddballs. Whole programs: every numbers-only corpus program prints node's output with every
// function but its top level compiled, on WebAssembly and natively.
//
// The tests are in fifteen files, each a runner process of its own, so that none is a long pole
// (tools/gate/docs/playbook-feature-tests.md §2.5; generic.test.ts took about 400 s under TK_CHECKS):
// generic-tjs.test.ts (tjs against ign); against tjs, on mid's interpreter and WebAssembly before mid's optimizer
// generic-engines-1…3.test.ts, and on those and native code after it generic-optimized-1…4.test.ts, each a share of
// the corpus (the lowering and the reference answers per program are the cost, not the engine: under TK_CHECKS, mid's
// interpreter alone took 196 s over the whole corpus and WebAssembly alone 228 s); generic-programs-wasm.test.ts and
// generic-programs-native.test.ts (the numbers-only programs); generic-int32-off.test.ts (int32 versions off, a
// function with no return); generic-coverage-1…3.test.ts (the counts, by share).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { optimizeMid, verifyMid } from '@go-go-golems/ctk-mid';
import { engineFor, fromBoundary, importProgram, lowerProgram, toBoundary, translate } from '../src/index.ts';
import { interpret } from './interpret.ts';
import type { CompiledProgram, EngineName, TjsIR } from '../src/index.ts';
import { PROGRAMS, fixture } from './corpus.ts';
import { SKIP, bounded } from './reference.ts';
import { numberWorldArgument, rng } from './rng.ts';

/** the programs whose every function but the top level is in the number world (design-doc/02 §2 and §8) */
export const NUMBERS_ONLY = ['bailouts.js', 'coverage.js', 'doubles.js', 'fib.js', 'gcd.js', 'mixed.js', 'nested.js', 'oddballs.js', 'overflow.js', 'sum.js'];

const ODD = [undefined, null, true, false];
/** hand-picked argument values: the oddballs, the int32 bounds, fractions, the special numbers */
const PICKED: unknown[] = [...ODD, 0, -0, 1, -1, 2, 7, 2147483647, -2147483648, 2147483648, 0.5, -2.5, 1e21, NaN, Infinity, -Infinity];

/** an outcome: the value, as Object.is compares it */
export const same = (a: unknown, b: unknown): boolean => Object.is(a, b);
export const show = (xs: unknown[]): string => xs.map(x => (Object.is(x, -0) ? '-0' : String(x))).join(', ');

export function runTjs(tjs: ModuleOf<TjsIR>, name: string, args: unknown[]): unknown {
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
export function references(program: string, tjs: ModuleOf<TjsIR>, seed: number, random: number): { name: string; args: unknown[]; want: unknown }[] {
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

/** call a generic version through its boundary entry on an engine */
export const callEntry = (engine: ReturnType<typeof engineFor>, program: CompiledProgram, name: string, args: unknown[]): unknown => {
  const f = program.functions.get(name)!;
  const [kind, x] = engine.invoke(f.entry, args.flatMap(a => toBoundary(a)!));
  return fromBoundary(kind, x);
};


/** how each corpus function is compiled: int32 and generic, generic only, or refused */
export function coverage(part = 1, parts = 1): { int32: number; generic: number; refused: number; functions: number; reasons: Map<string, number> } {
  const c = { int32: 0, generic: 0, refused: 0, functions: 0, reasons: new Map<string, number>() };
  for (const program of PROGRAMS.filter((_, i) => i % parts === part - 1)) {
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

/** the corpus's coverage when this test was written; a change of the corpus or of a policy changes it (CTK-JS-013:
 * numbers.js, 294/70/98 before; CTK-JS-011: its six programs, 320/77/108 before; CTK-JS-014: profiles.js; 380/90/125
 * before iterators.js read @@iterator accessors, 384/91/126 before symbols.js's borrowed @@hasInstance, 385/91/127
 * before shapes.js's inherited setter, CTK-JS-007; 386/91/127 before tofixed.js, CTK-JS-016; 390/91/127 before CTK-JS-015's
 * fieldreps.js, elementkinds.js and strfast.js; 438/97/142 before CTK-JS-017's polycalls.js and virtual.js; 498/103/152
 * before CTK-JS-018's closureis.js and retype.js; 514/109/158 before CTK-JS-021's inplace.js; 520/109/158
 * before CTK-JS-022's respeculate.js; each also moves the shares) */
export const COVERAGE = { functions: 527, int32: 110, generic: 159 };
/** the same, by share of the corpus (every third program from the first, second, third: generic-coverage-1…3.test.ts);
 * they add up to COVERAGE */
export const COVERAGE_SHARES = [
  { functions: 230, int32: 56, generic: 87 },
  { functions: 173, int32: 25, generic: 38 },
  { functions: 124, int32: 29, generic: 34 },
];

/** the test that generic versions (after mid's optimizer, or before it) give on these engines what tjs gives, for share
 * `part` of `parts` of the corpus (every parts-th program from the part-th): the lowering and the ign interpreter's
 * answers per program are the cost, so a file takes a share of the programs, not an engine */
export function engineTest(optimize: boolean, engines: EngineName[], part: number, parts: number): void {
  test(`generic versions${optimize ? " after mid's optimizer" : ''} on ${engines.join(', ')} give what tjs gives (programs ${part} of ${parts})`, () => {
    for (const program of PROGRAMS.filter((_, i) => i % parts === part - 1)) {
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
}

/** the test that the numbers-only programs print node's output with their functions compiled on an engine */
export function programsTest(engine: EngineName, skip: string | false): void {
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

}
