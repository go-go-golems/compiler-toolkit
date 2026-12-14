// The passes that run by name (sccp, pe, specialize, promote, webs, bcm, dfe), each alone on r0 (promote after pe,
// which is what leaves frame cells at constant addresses): the tree invariants hold, the program agrees with r0 on
// every function's cases, the image agrees with the evaluator, and each pass changes the projects that exercise it.
// The whole corpus goes through each pass in the ticket's scripts/08-named-passes-sweep.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { compile, compileSource } from '../src/project.ts';
import { readProject } from '../src/read-project.ts';
import { optimize, sequence } from '../src/passes/pipelines.ts';
import { checkTrees } from '../src/passes/pass.ts';
import { lower } from '../src/backend/index.ts';
import { imageAgrees, programAgrees } from '../src/check.ts';
import { metaOf, type TypedModule } from '../src/ir.ts';
import { NAMED_PASSES, peLog } from '../src/passes/named.ts';

const corpus = fileURLToPath(new URL('../corpus/', import.meta.url));
const r0s = new Map<string, TypedModule>();
const r0 = (id: string) => {
  if (!r0s.has(id)) r0s.set(id, compile(readProject(corpus + id)));
  return r0s.get(id)!;
};

/** run the passes on a project's r0 and check everything; the optimized module and whether the last pass changed it */
function keeps(before: TypedModule, passes: string[]) {
  const { module: after, steps } = optimize(before, sequence(...passes));
  assert.deepEqual(checkTrees(after), [], `${passes} trees`);
  const prog = programAgrees(before, after);
  assert.deepEqual(prog.failures, [], `${passes} against r0`);
  assert.ok(prog.agree > 0);
  const img = imageAgrees(after, lower(after).image);
  assert.deepEqual(img.failures, [], `${passes} image`);
  assert.ok(img.agree > 0);
  return { after, changed: steps[steps.length - 1].changed };
}

test('every named pass is registered under its name', () => {
  assert.deepEqual(NAMED_PASSES.map(p => p.name), ['sccp', 'pe', 'specialize', 'promote', 'webs', 'bcm', 'dfe']);
});

test('sccp: constants and dead code; a branch decided by a constant makes the phi of the taken arm constant', () => {
  for (const id of ['constants', 'dead-code']) assert.ok(keeps(r0(id), ['sccp']).changed, id);
  const mod = compileSource(`
function pick(a: i32): i32 {
  let x: i32 = 1;
  let y: i32 = 0;
  if (x === 1) { y = 2; } else { y = a; }
  return y + a;
}`);
  const { after, changed } = keeps(mod, ['sccp']);
  assert.ok(changed);
  // y has two reaching definitions, but only the then-arm executes: its read is the constant 2
  assert.match(String(after.fn('pick')), /const 2\n\s+%\d+ = get a\n\s+%\d+ = add/);
});

test('pe: the bytecode VM on its code image, per entry, is the workbench residual (20 and 18 variants, 42 and 40 statements)', () => {
  const { after, changed } = keeps(r0('bytecode-vm'), ['pe']);
  assert.ok(changed);
  const done = Object.fromEntries(peLog.filter(r => typeof r !== 'string').map(r => [(r as any).fn, r]));
  assert.deepEqual(
    Object.keys(done).sort(),
    ['runVm__entry_0', 'runVm__entry_34'],
  );
  assert.equal(done.runVm__entry_0.variants, 20);
  assert.equal(done.runVm__entry_0.statements, 42);
  assert.equal(done.runVm__entry_34.variants, 18);
  assert.equal(done.runVm__entry_34.statements, 40);
  // the general VM (entry unbound) runs past the budget and stays as it was, behind the dispatch
  assert.ok(peLog.some(r => typeof r === 'string' && /runVm needs more than/.test(r)));
  assert.deepEqual(after.fn('runVm').meta.dispatch, ['runVm__entry_0', 'runVm__entry_34']);
  // the residual reads no bytecode: the code buffer's loads were all run at specialization time
  assert.doesNotMatch(String(after.fn('runVm__entry_0')), /load16u|caddr/);
  // a second pe changes nothing
  assert.equal(optimize(after, sequence('pe')).steps[0].changed, false);
});

test('pe refuses where a store could write the bound buffer, and then makes no variant', () => {
  const { changed } = keeps(r0('f32-dsp'), ['pe']);
  assert.equal(changed, false);
  assert.ok(peLog.every(r => typeof r === 'string' && /stores outside its frame arrays/.test(r)));
});

test('specialize: oneOf inputs become variants behind a dispatch; pinned strings and cells fold their reads', () => {
  const vm = keeps(r0('bytecode-vm'), ['specialize']);
  assert.ok(vm.changed);
  assert.deepEqual(vm.after.fn('runVm').meta.dispatch, ['runVm__entry_0', 'runVm__entry_34']);
  assert.doesNotMatch(String(vm.after.fn('runVm__entry_34')), /get entry/);
  const strings = keeps(r0('strings'), ['specialize']);
  assert.ok(strings.changed);
  // a function some function calls keeps its parameters: the host is not its only caller
  const mod = compileSource(`
function inner(k: i32): i32 { return k * 3; }
function outer(k: i32): i32 { return inner(k) + inner(k + 1); }`, { inner: { k: 4 }, outer: { k: 5 } } as any);
  const { after } = keeps(mod, ['specialize']);
  assert.match(String(after.fn('inner')), /get k/);
  assert.doesNotMatch(String(after.fn('outer')), /get k/);
});

test('promote: after pe every frame access of the VM residuals has a constant address, and the cells become locals', () => {
  const { after, changed } = keeps(r0('bytecode-vm'), ['pe', 'promote']);
  assert.ok(changed);
  for (const n of ['runVm__entry_0', 'runVm__entry_34']) {
    const f = after.fn(n);
    assert.equal(metaOf(f).sig.arrayBytes, undefined, n);
    assert.doesNotMatch(String(f), /aaddr|zero/);
  }
  // the general VM indexes its stack dynamically: untouched
  assert.equal(metaOf(after.fn('runVm')).sig.arrayBytes, 32);
  assert.equal(optimize(r0('bytecode-vm'), sequence('promote')).steps[0].changed, false);
});

test('webs: reused locals split into their webs', () => {
  for (const id of ['gcd', 'params-demo']) assert.ok(keeps(r0(id), ['webs']).changed, id);
  const { after, changed } = keeps(r0('bytecode-vm'), ['pe', 'promote', 'webs']);
  assert.ok(changed);
  // the operand stack's top cell is one local per push
  const names = metaOf(after.fn('runVm__entry_0')).locals.filter(l => l.madeBy === 'webs').map(l => l.name);
  assert.ok(names.filter(n => n === 'frame0').length >= 5, names.join(' '));
});

test('bcm: checked text addresses on one receiver share their checks', () => {
  for (const id of ['histogram', 'sort', 'bounds-lab']) {
    const { after, changed } = keeps(r0(id), ['bcm']);
    assert.ok(changed, id);
    const caddrs = (m: TypedModule) => m.fns.reduce((n, f) => n + f.values().filter(v => v.kind === 'caddr').length, 0);
    assert.ok(caddrs(after) < caddrs(r0(id)), id);
  }
});

test('dfe: the functions no entry reaches go; without entries nothing does', () => {
  const mod = r0('call-chain').clone() as TypedModule;
  assert.equal(optimize(mod, sequence('dfe')).steps[0].changed, false);
  mod.meta.entries = ['g'];
  const { after, changed } = keeps(mod, ['dfe']);
  assert.ok(changed);
  assert.deepEqual(after.fns.map(f => f.name).sort(), ['g', 'h']);
  // every function of these programs is reachable from their entries
  assert.equal(optimize(r0('regex-nfa'), sequence('dfe')).steps[0].changed, false);
});
