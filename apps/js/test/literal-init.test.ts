import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { compileSource, compileWhole, runWhole, translate } from '../src/index.ts';

test('packed computed literal stores use the original array across a collecting or throwing getter', () => {
  const source = `
    function path(task, name, index) { return [task.parent, name, index]; }
    function sparse(a) { return [a, , a]; }
    var reads = 0, root = {}, task = {};
    Object.defineProperty(task, 'parent', {get: function() {
      reads++;
      if (reads === 2) throw 'stop';
      return {root: root};
    }});
    var a = path(task, 'row', 2.5);
    console.log(a.length, a[0].root === root, a[1], a[2], reads);
    try { path(task, 'other', 7); } catch (e) { console.log(e, reads); }
    var b = sparse(root);
    console.log(b.length, 1 in b, b[0] === b[2]);
  `;
  const { program } = compileSource(source);
  const p = compileWhole(translate(program).module, { gc: { interval: 1, verify: true } });
  assert.deepEqual([...p.rejected], []);
  const stores = (name: string) => (p.tjs.fns.find(f => f.name === name)!.values() as AnyValue[])
    .filter(v => v.kind === 'runtime_call').map(v => v.attrs.builtin)
    .filter(n => n === 'JSStoreLiteralElement' || n === 'JSDefineOwnKeyed');
  assert.deepEqual(stores('path'), Array(3).fill('JSStoreLiteralElement'));
  assert.ok(stores('sparse').includes('JSDefineOwnKeyed'));
  const result = runWhole(p, 'native');
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, execFileSync(process.execPath, ['-e', source], { encoding: 'utf8' }));
});
