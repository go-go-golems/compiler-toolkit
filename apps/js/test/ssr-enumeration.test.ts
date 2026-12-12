import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileSource, compileWhole, runWhole, translate } from '../src/index.ts';

test('SSR enumeration preserves order, shadowing, mutation and getter effects', () => {
  const source = `
    function keys(o) {
      var result = '';
      for (var k in o) result += k + ',';
      return result;
    }
    var p = Object.create(null);
    var o = Object.create(p);
    var reads = 0;
    Object.defineProperty(o, 'hidden', { value: 3 });
    Object.defineProperty(o, 'value', { enumerable: true, get: function () { reads++; return 1; } });
    o.z = 1; o[9] = 1; o[2] = 1; o[Symbol('private')] = 1;
    console.log(keys(o), reads, o.value, reads);
    p.hidden = 4; p.parent = 1;
    console.log(keys(o), keys(p), keys(Object.create(o)));
    console.log(keys('ab'), keys(null), keys(undefined));
    var d = { first: 1, second: 2 };
    for (var name in d) { console.log(name); delete d.second; }
  `;
  const { program } = compileSource(source);
  for (const ssrEnumeration of ['intrinsic', 'tjs', 'separate', 'extended', undefined] as const) {
    const p = compileWhole(translate(program).module, { ssrEnumeration });
    assert.deepEqual([...p.rejected], []);
    assert.equal(p.names.includes('SSREnumerate'), !!ssrEnumeration);
    const result = runWhole(p, 'native');
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout, '2,9,value,z, 0 1 1\n2,9,value,z,parent, hidden,parent, 2,9,value,z,parent,\n0,1,  \nfirst\n');
  }
});
