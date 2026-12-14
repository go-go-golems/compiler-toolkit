// The O1 and O2 passes (src/passes/basic.ts) and the pipelines: each pass alone, and O1 and O2, keep the tree
// invariants and the meaning (the evaluator on the program before and after), and the image of the result agrees with
// the evaluator; each pass changes at least one of the projects; the analyses on a small loop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { compile, compileSource } from '../src/project.ts';
import { readProject } from '../src/read-project.ts';
import { lower } from '../src/backend/index.ts';
import { imageAgrees, programAgrees } from '../src/check.ts';
import { O1, O2, optimize, PIPELINES, sequence } from '../src/passes/pipelines.ts';
import { checkTrees } from '../src/passes/pass.ts';
import { liveness, ranges, ssa, type LiveView, type RangeView, type SsaView } from '../src/passes/analyses.ts';
import { stmtsOf, type TypedModule } from '../src/ir.ts';
import { evaluate, Memory } from '../src/eval.ts';

const corpus = fileURLToPath(new URL('../corpus/', import.meta.url));
const PROJECTS = ['algebra', 'bounds-lab', 'branches', 'constants', 'dead-code', 'f32-dsp', 'licm-nested', 'strength', 'value-numbering'];
const BASIC = ['cfg', 'fold', 'simplify', 'constprop', 'dce', 'licm', 'lvn', 'strength', 'bce', 'subst'];
const r0s = new Map<string, TypedModule>(PROJECTS.map(id => [id, compile(readProject(corpus + id))]));

const keeps = (id: string, r0: TypedModule, mod: TypedModule, what: string) => {
  assert.deepEqual(checkTrees(mod), [], `${id} ${what}: trees`);
  assert.deepEqual(programAgrees(r0, mod, { count: 12 }).failures, [], `${id} ${what}: meaning`);
  assert.deepEqual(imageAgrees(mod, lower(mod).image, { count: 12 }).failures, [], `${id} ${what}: image`);
};

test('each O2 pass alone keeps the trees and the meaning, and changes some project', () => {
  for (const p of BASIC) {
    let changed = 0;
    for (const [id, r0] of r0s) {
      const { module, steps } = optimize(r0, sequence(p));
      if (steps[0].changed) changed++;
      keeps(id, r0, module, p);
    }
    assert.ok(changed > 0, `${p} changes none of ${PROJECTS.join(', ')}`);
  }
});

test('O1 and O2 keep the meaning and shrink the programs', () => {
  for (const pipeline of [O1, O2]) {
    let before = 0,
      after = 0;
    for (const [id, r0] of r0s) {
      const { module } = optimize(r0, pipeline);
      keeps(id, r0, module, pipeline.name);
      before += r0.fns.reduce((n, f) => n + f.size, 0);
      after += module.fns.reduce((n, f) => n + f.size, 0);
    }
    assert.ok(after < before, `${pipeline.name}: ${after} values, r0 ${before}`);
  }
  const prefix = O1.steps().describe();
  assert.deepEqual(O2.steps().describe().slice(0, prefix.length), prefix);
});

test('the pipeline leaves r0 unchanged and reports each step', () => {
  const r0 = r0s.get('strength')!;
  const text = String(r0);
  const { steps } = optimize(r0, O2, { trace: true });
  assert.equal(String(r0), text);
  assert.deepEqual(steps.map(s => s.pass), O2.steps().map(p => p.name));
  for (const s of steps) assert.equal(s.text !== undefined, s.changed);
});

test('strength needs a proof; div-to-shift (the broken pipeline) is caught', () => {
  const src = `
function half(x: i32): i32 { return x / 2; }
function halfUp(n: i32): i32 { let s = 0; let i = 0; while (i < n) { s = s + i / 4 + i % 8; i = i + 1; } return s; }`;
  const r0 = compileSource(src);
  const s = optimize(r0, sequence('strength')).module;
  assert.match(String(s.fn('half')), /div/);
  assert.doesNotMatch(String(s.fn('halfUp')), /div|rem/);
  const broken = optimize(r0, PIPELINES.get('broken')!).module;
  assert.ok(programAgrees(r0, broken).failures.length > 0);
});

test('licm moves an invariant tree to a preheader it makes; lvn computes a repeated tree once', () => {
  const src = `
function f(a: i32, b: i32, n: i32): i32 { let s = 0; let i = 0; while (i < n) { s = s + (a * b + 3) + (i * 5 + 1) * (i * 5 + 1); i = i + 1; } return s; }`;
  const r0 = compileSource(src);
  const { module } = optimize(r0, sequence('licm', 'lvn'));
  const text = String(module.fn('f'));
  assert.match(text, /set inv = /);
  assert.match(text, /set vn = /);
  keeps('licm-lvn', r0, module, 'licm lvn');
});

test('analyses: liveness, ranges with branch refinement, single assignment', () => {
  const r0 = compileSource(`function g(n: i32): i32 { let i = 0; let s = 0; while (i < 10) { s = s + i; i = i + 1; } return s + n; }`);
  const f = r0.fn('g');
  const live = f.get(liveness as any) as LiveView;
  const R = f.get(ranges as any) as RangeView;
  const S = f.get(ssa as any) as SsaView;
  const head = f.blocks[1];
  const names = (set: ReadonlySet<number>) => [...set].map(l => f.meta.locals[l].name).sort();
  assert.deepEqual(names(live.in(head)), ['i', 'n', 's']);
  // in the body, i is in [0, 9]: the loop test narrows the widened interval
  const body = head.terminator!.targets![1];
  const first = stmtsOf(body)[0];
  assert.deepEqual(R.at(first, f.meta.locals.findIndex((l: any) => l.name === 'i')), [0, 9]);
  assert.equal(S.phis.get(head)!.length, 2);
});

test('lvn: a cached tree is forgotten when a local its first occurrence read is set, also after it was rewritten', () => {
  // PR #4 review: lvn caches (c + b) + (c + b), then puts its two c + b into a local; the cached tree then reads
  // that local, not c, and `c = c + 1` did not forget it, so the return reused the sum from before the increment
  const r0 = compileSource(
    'function f(a: i32, b: i32): i32 { let c = a; let x = (c + b) + (c + b); c = c + 1; return (c + b) + (c + b) + x; }',
  );
  for (const p of [sequence('lvn'), O2, PIPELINES.get('loops')!]) {
    const { module } = optimize(r0, p);
    assert.equal(evaluate(module, 'f', [1, 2], new Memory().bytes).result, 14, p.name);
    keeps('lvn-reads', r0, module, p.name);
  }
});

test('bce: the edge that proved i < len must dominate the check, not only the block it leads to', () => {
  // PR #4 review: after cfg, `if (i < a.length) {} else { x = 1; }` sends both arms to one block, and the read after
  // it is reached whether or not i < a.length
  const r0 = compileSource(`
function f(a: buffer, i: i32): i32 { if (i < 0) { return 0; } let x = 0; if (i < a.length) {} else { x = 1; } return a.charCodeAt(i) + x; }
function g(a: buffer, i: i32): i32 { if (i < 0) { return 0; } if (i < a.length) { return a.charCodeAt(i); } return -1; }
function s(a: buffer): i32 { let t = 0; let i = 0; while (i < a.length) { t = t + a.charCodeAt(i); i = i + 1; } return t; }`);
  const M = new Memory();
  const one = M.buffer([7], 'a');
  const trap = evaluate(r0, 'f', [one, 3], M.bytes).trap;
  assert.match(String(trap), /checked address out of range/);
  for (const p of [sequence('cfg', 'bce'), O2, PIPELINES.get('speed')!, PIPELINES.get('checks')!]) {
    const { module } = optimize(r0, p);
    assert.equal(evaluate(module, 'f', [one, 3], M.bytes).trap, trap, `${p.name}: f(a of length 1, 3)`);
    keeps('bce-edge', r0, module, p.name);
    // where the edge into the read is the proof, the check still goes
    for (const fn of ['g', 's']) assert.doesNotMatch(String(module.fn(fn)), /caddr|geu/, `${p.name}: ${fn}`);
  }
});
