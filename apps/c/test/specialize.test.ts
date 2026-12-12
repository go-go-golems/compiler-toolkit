// mid's interpreter specializer on ctk-c (CTK-045): the toy interpreter of test/specialize/toy.c, called with constant
// bytecode, becomes the bytecode program (the explainer's SSA after mid's optimizer), runs with the interpreter's
// outputs, and every specialized copy passes the check against the interpreter; the tagged toy (tagged.c) keeps no
// tag test and no overflow test on its loop counter, and each fact that removed a check is validated.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { checkCopies, checkFacts } from '@go-go-golems/ctk-mid';
import type { SpecializeReport, WasmModule } from '@go-go-golems/ctk-mid';
import { compileProgram } from '../src/index.ts';
import type { CompileOptions } from '../src/index.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { run } from '../src/run/test-host.ts';

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'specialize');

/** a test program around one of the toys: main prints `sum(n)` (and the result's tag, or the values freed) for each n */
function program(toy: string, ns: number[], tagged: boolean): { path: string; text: string } {
  const show = tagged
    ? 'print_int(sum(n)); putchar(ret_tag ? \'f\' : \'i\');'
    : toy === 'boxed.c'
      ? 'print_int(sum(n)); putchar(\' \'); print_int(frees);'
      : 'print_int(sum(n)); putchar(\' \'); print_int(negsum(n));';
  const text = `#include "${toy}"
void print_int(int);
int putchar(int);
int main(void) {
  static const int ns[] = { ${ns.join(', ')} };
  for (unsigned k = 0; k < sizeof ns / sizeof ns[0]; k++) { int n = ns[k]; ${show} putchar('\\n'); }
  return 0;
}
`;
  return { path: join(DIR, `${toy}.main.c`), text };
}

interface Built {
  out: string;
  report: SpecializeReport | undefined;
  sum: string;
  facts: { folded: AnyValue; from: AnyValue[] }[];
  copies?: ReturnType<typeof checkCopies>[];
  factCheck?: ReturnType<typeof checkFacts>;
}

function build(toy: string, ns: number[], tagged: boolean, opts: CompileOptions & { mutate?: boolean } = {}): Built {
  let report: SpecializeReport | undefined;
  const facts: Built['facts'] = [];
  const b: Partial<Built> = {};
  const r = compileProgram([program(toy, ns, tagged)], {
    resolve: fileResolver([]),
    ...opts,
    onFact: (folded, from) => facts.push({ folded, from }),
    onSpecialized: (rep, ir, wasm: WasmModule) => {
      report = rep;
      for (const s of rep.specialized) {
        if (opts.mutate) {
          // a wrong copy: one add of the specialized code becomes a subtraction
          const add = (s.caller.values('i32.add') as AnyValue[]).find(v => s.owner.has(v.block as never));
          add!.replaceWith(bb => (bb as any)['i32.sub'](add!.args[0], add!.args[1]));
        }
        (b.copies ??= []).push(checkCopies(ir as never, s, wasm, { random: 64 }));
        b.factCheck = checkFacts(s.refines, { random: 1024 });
      }
    },
  });
  // a wrong copy may not end: it is checked, not run
  return { ...b, out: opts.mutate ? '' : run(r.program).out, report, sum: String(r.program.ir.fn('sum')), facts };
}

// small n: the unspecialized build interprets the interpreter on mid's interpreter (the native script runs large n)
const NS = [-1, 0, 1, 2, 3, 5, 10, 100];

test('the toy: specialized, the explainer\'s SSA, the interpreter\'s outputs, every copy checked', () => {
  const plain = build('toy.c', NS, false, { specialize: false });
  const spec = build('toy.c', NS, false);
  assert.equal(spec.out, plain.out);
  assert.equal(spec.out, NS.map(n => `${n > 0 ? (n * (n - 1)) / 2 : 0} ${n > 0 ? -(n * (n - 1)) / 2 : 0}\n`).join(''));
  assert.deepEqual(spec.report!.refused, []);
  // sum and negsum; negsum's NEG passes the stack's address to the runtime, so the stack is written out for that call
  assert.equal(spec.report!.specialized.length, 2);
  assert.deepEqual(spec.report!.specialized.map(s => s.materialized), [0, 1]);
  // -fno-specialize: the call stays, the markers are gone
  assert.match(plain.sum, /call run/);
  assert.equal(plain.report!.specialized.length, 0);
  // the shape: one loop, one compare, two adds, no memory, no dispatch, no call
  const ops = (k: string) => spec.sum.split('\n').filter(l => l.includes(` = ${k} `)).length;
  assert.equal(ops('i32.lt_s'), 1);
  assert.equal(ops('i32.add'), 2);
  for (const k of ['i32.load', 'i32.store', 'call', 'switch', 'memory.copy']) assert.ok(!spec.sum.includes(k), `${k} in\n${spec.sum}`);
  assert.equal(spec.sum.split('\n').filter(l => / = arg$/.test(l)).length, 2, spec.sum);
  // every copy agrees with the interpreter
  assert.deepEqual(spec.copies!.map(c => c.copies), [19, 20]);
  assert.deepEqual(spec.copies!.flatMap(c => c.failures), []);
  assert.deepEqual(spec.factCheck!.failures, []);
});

test('the per-copy check names a wrong copy', () => {
  const bad = build('toy.c', [3], false, { mutate: true, optimize: false });
  assert.ok(bad.copies![0]!.failures.length >= 1);
  assert.match(bad.copies![0]!.failures[0]!, /^key \d+ \(node \d+\): /);
});

test('the tagged toy: the loop counter keeps no tag test and no overflow test; each fact used is validated', () => {
  const plain = build('tagged.c', NS, true, { specialize: false });
  const spec = build('tagged.c', NS, true);
  assert.equal(spec.out, plain.out);
  assert.equal(spec.out, NS.map(n => `${n > 0 ? (n * (n - 1)) / 2 : 0}i\n`).join(''));
  assert.deepEqual(spec.report!.refused, []);
  assert.deepEqual(spec.copies![0]!.failures, []);
  // the facts: refines on the loop's i < n edge, each validated against its condition
  const s = spec.report!.specialized[0]!;
  assert.ok(s.refines.length >= 2);
  assert.ok(spec.factCheck!.facts >= 2 && spec.factCheck!.samples > 0);
  assert.deepEqual(spec.factCheck!.failures, []);
  // the optimizer used them: an overflow test of i + 1 folded, reading a refine's facts
  assert.ok(spec.facts.length >= 1);
  for (const f of spec.facts) assert.ok(f.from.some(v => v.kind === 'refine' || s.refines.includes(v)));
  // what remains: the overflow test of s + i only (s is not bounded), and no tag test of i after the loop's
  const overflowTests = spec.sum.split('\n').filter(l => / = i64\.(eq|ne) /.test(l)).length;
  assert.equal(overflowTests, 1, spec.sum);
});

test('the boxed toy: punned loads, an alloca stack popped by address, helpers with frames of their own (CTK-JS-020)', () => {
  const plain = build('boxed.c', NS, false, { specialize: false });
  const spec = build('boxed.c', NS, false);
  assert.equal(spec.out, plain.out);
  // sum(n), and the values free_value saw: eleven ints a call
  assert.equal(spec.out, NS.map((n, k) => `${n > 0 ? (n * (n - 1)) / 2 : 0} ${11 * (k + 1)}\n`).join(''));
  assert.deepEqual(spec.report!.refused, []);
  assert.equal(spec.report!.specialized.length, 1);
  assert.deepEqual(spec.copies![0]!.failures, []);
  for (const k of ['call run', 'switch']) assert.ok(!spec.sum.includes(k), `${k} in\n${spec.sum}`);
});
