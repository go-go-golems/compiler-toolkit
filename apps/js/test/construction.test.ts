import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { compileSource, compileWhole, recordProfile, runWhole, translate } from '../src/index.ts';
import { MAX_POLYMORPHISM } from '../src/profile.ts';

test('copies guard the destination, key, representation and prototype independently of the source', () => {
  // More distinct prefixes than the profile can retain. "tags" and "title"
  // have identical low four hash bits and both transition from the empty map.
  const source = `
    function copy(source, end) {
      var dest = {};
      for (var k in source) if (k !== 'skip') dest[k] = source[k];
      dest.end = end;
      return dest;
    }
    var shapes = [{tags:1.25,b:1}, {title:2,c:2}, {skip:5,d:3,b:4},
                  {e:5,f:6}, {g:7,h:8}, {tags:'text',end:0}, {3:'index'}];
    for (var i = 0; i < shapes.length; ++i)
      console.log(JSON.stringify(copy(shapes[i], i)));
    var src = {}, values = [1, 2, 3, -1, 4], reads = 0, calls = 0, seen;
    Object.defineProperty(src, 'ctkCopyEvent', {
      enumerable: true, get: function() { return values[reads++]; }
    });
    function run() {
      try {
        var o = copy(src, 42);
        console.log(JSON.stringify(o), reads, calls, seen === o);
      } catch (e) { console.log(e, reads, calls, seen.end); }
    }
    run(); run();
    Object.defineProperty(Object.prototype, 'ctkCopyEvent', {
      configurable: true,
      set: function(x) {
        calls++;
        seen = this;
        if (x < 0) throw 'stop';
        this.value = x;
      }
    });
    run(); run();
    delete Object.prototype.ctkCopyEvent;
    run();
  `;
  const input = compileSource(source);
  assert.deepEqual(input.refused, []);
  const profile = recordProfile(translate(input.program).module, {
    global: Object.create(globalThis, { console: { value: { log() {} } } }),
  });
  const p = compileWhole(translate(input.program).module, { profile, ssrExperiments: ['iteration'] });
  assert.deepEqual([...p.rejected], []);
  const ops = p.tjs.fns.find(f => f.name === 'copy')!.values() as AnyValue[];
  const store = ops.find(v => v.kind === 'construction_store');
  assert.ok(store);
  assert.equal(store.arg(0).kind, 'empty_object');
  assert.equal(store.arg(1), store.arg(2).arg(1));
  assert.equal(store.arg(2).kind, 'iteration_load');
  assert.ok(ops.some(v => v.kind === 'named_store' && v.arg(0) === store.arg(0) &&
    v.attrs.key === 'end' && v.attrs.entries === MAX_POLYMORPHISM));
  const result = runWhole(p, 'native');
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, execFileSync(process.execPath, ['-e', source], { encoding: 'utf8' }));
});
