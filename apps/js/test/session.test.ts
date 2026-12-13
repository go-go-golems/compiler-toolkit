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
  const op = Tjs.opNamed('untag_int32');
  assert.deepEqual(Tjs.complete(op.name), [{ name: op.name, args: 2, attrs: [], rep: 'int32' }]);
  assert.match(op.help().summary, /32-bit/);
  const value = spec.tjs.fns.flatMap(f => (f.values() as AnyValue[]).filter(v => v.kind === op.name))[0];
  assert.ok(value);
  const help = JSON.parse(JSON.stringify(op.help({ value })));
  assert.ok(help.detail.includes(value.arg(1).attrs.site));
  assert.deepEqual(help.highlights, value.args.map(arg => arg.id));
  assert.equal(g.runs('optimized'), 0);
  assert.throws(() => g.stageNamed('specialzed' as 'specialized'), /specialized/);
});
