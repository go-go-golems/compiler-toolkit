import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { Tjs, adversarialProfile, jsCompilation, optimizerOptions, speculateWhole, importProgram, translate } from '../src/index.ts';
import { fixture } from './corpus.ts';

const frontend = (path: string) => {
  const sample = fixture(path);
  return translate(importProgram(sample.listing, sample.source)).module;
};

test('interleaved JS sessions reuse training and specialization across budget edits', () => {
  const a = jsCompilation<string>('retype.js', frontend).set('training', 'record');
  const b = jsCompilation<string>('retype.js', frontend).set('training', 'record');
  const baseline = a.get('optimized');
  const before = String(a.get('specialized').tjs);
  const fresh = (maxCallee?: number) => speculateWhole(frontend('retype.js'), { profile: a.get('profile'), maxCallee });
  assert.equal(String(baseline.tjs), String(fresh().tjs));
  const variant = a.set('settings', optimizerOptions({ maxCallee: 0 })).get('optimized');
  assert.notEqual(String(variant.tjs), String(baseline.tjs));
  assert.equal(String(variant.tjs), String(fresh(0).tjs));
  assert.equal(String(b.get('optimized').tjs), String(baseline.tjs));
  assert.equal(String(a.set('settings', {}).get('optimized').tjs), String(baseline.tjs));
  assert.equal(String(a.get('specialized').tjs), before);
  assert.deepEqual((['ign', 'profile', 'specialized', 'optimized', 'linked'] as const).map(k => a.runs(k)), [1, 1, 1, 3, 0]);
  assert.equal(b.runs('optimized'), 1);
  a.set('training', undefined).get('optimized');
  assert.equal(a.runs('specialized'), 2);
  assert.equal(a.runs('ign'), 1);
  a.set('source', 'overflow.js').get('optimized');
  assert.equal(a.runs('ign'), 2);
  assert.throws(() => optimizerOptions({ maxCallee: -1 }), /at least 0/);
});

test('inspect a real guard without exporting live compiler objects', () => {
  const g = jsCompilation<string>('retype.js', frontend).set('training', 'record');
  g.set('training', adversarialProfile(g.get('profile')!, ['smi']));
  const spec = g.get('specialized');
  const op = Tjs.ops().get('untag_int32');
  assert.deepEqual(Tjs.complete(op.name), [{ name: op.name, args: 2, attrs: [], rep: 'int32' }]);
  assert.match(op.help().summary, /32-bit/);
  const value = spec.tjs.fns.flatMap(f => (f.values() as AnyValue[]).filter(v => v.kind === op.name))[0];
  assert.ok(value);
  const help = JSON.parse(JSON.stringify(op.help({ value })));
  assert.ok(help.detail.includes(value.arg(1).attrs.site));
  assert.deepEqual(help.highlights, value.args.map(arg => arg.id));
  assert.equal(g.runs('optimized'), 0);
  assert.throws(() => g.stages().get('specialzed' as 'specialized'), /specialized/);
});

test('a JS session restores per-occurrence evidence and isolated stats across suffix edits', () => {
  const calls: string[] = [];
  const graph = jsCompilation('retype.js', frontend, {
    capture(module, pass, _i, run) {
      calls.push(pass.name);
      const before = String(module);
      run();
      return { before, after: String(module) };
    },
  }).set('training', 'record');
  const base = graph.get('experiment');
  assert.equal(base.steps.length, 5);
  assert.ok(base.result.maps);
  base.result.inlined!.refused.set('poison', 1);
  const edited = graph.set('settings', { eliminateLoads: false }).get('experiment');
  assert.equal(edited.reused, 3);
  assert.equal(edited.executed, 1);
  assert.equal(edited.result.maps, null);
  assert.equal(edited.result.inlined!.refused.has('poison'), false);
  assert.equal(edited.steps[0].observation, base.steps[0].observation);
  assert.equal(calls.length, 6);
  assert.equal(edited.steps[3].observation.before, base.steps[2].observation.after);
  const profile = graph.get('profile');
  const fresh = speculateWhole(frontend('retype.js'), { profile, eliminateLoads: false });
  assert.equal(String(edited.result.tjs), String(fresh.tjs));
  const restored = graph.set('settings', {}).get('experiment');
  assert.equal(restored.reused, 3);
  assert.deepEqual(restored.result.maps, base.result.maps);
  assert.equal(graph.set('settings', { maxCallee: 0 }).get('experiment').reused, 0);
  assert.equal(graph.runs('profile'), 1);
  assert.equal(graph.runs('optimizer'), 1);
  assert.equal(graph.set('training', undefined).get('experiment').steps.length, 0);
  assert.equal(graph.runs('optimizer'), 2);
});
