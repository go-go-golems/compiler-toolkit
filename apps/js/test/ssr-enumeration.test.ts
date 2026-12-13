import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { HOT } from '../src/narrow.ts';
import { compileSource, compileWhole, recordProfile, runWhole, translate } from '../src/index.ts';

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
  for (const enabled of [true, false]) {
    const p = compileWhole(translate(program).module, { ssrExperiments: enabled ? ['iteration'] : [] });
    assert.deepEqual([...p.rejected], []);
    assert.equal(p.names.includes('SSREnumerate'), enabled);
    const result = runWhole(p, 'native');
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout, '2,9,value,z, 0 1 1\n2,9,value,z,parent, hidden,parent, 2,9,value,z,parent,\n0,1,  \nfirst\n');
  }
});

test('SSR enumeration rechecks named and indexed inheritance after an empty parent', () => {
  const source = `
    function keys(o) {
      var result = '';
      for (var k in o) result += k + ',';
      return result;
    }
    var a = { first: 1, last: 2 };
    a[Symbol('s')] = 3;
    console.log(keys(a), keys(a));
    Object.defineProperty(Object.prototype, 'extra', { configurable: true, value: 1 });
    console.log(keys(a));
    Object.defineProperty(Object.prototype, 'extra', { enumerable: true });
    console.log(keys(a));
    delete Object.prototype.extra;
    console.log(keys(a), keys(a));
    Object.prototype[7] = 1;
    console.log(keys(a));
    delete Object.prototype[7];

    var parent = Object.create(null);
    var child = Object.create(parent);
    child.own = 1;
    console.log(keys(child), keys(Object.create(parent)));
    parent.added = 2;
    console.log(keys(child));
    delete parent.added;
    console.log(keys(child));
    Object.setPrototypeOf(parent, { deep: 3 });
    console.log(keys(child), keys(new String('xy')));
  `;
  const input = compileSource(source);
  assert.deepEqual(input.refused, []);
  const p = compileWhole(translate(input.program).module, { ssrExperiments: ['iteration'] });
  assert.deepEqual([...p.rejected], []);
  assert.ok(p.names.includes('EmptyEnumerableParent'));
  const result = runWhole(p, 'native');
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, execFileSync(process.execPath, ['-e', source], { encoding: 'utf8' }));
});

test('an inherited method cache follows shadows, sibling functions and prototype changes', () => {
  const source = `
    var owns = Object.prototype.hasOwnProperty;
    var other = Object.prototype.toString;
    var original = Function.prototype.call;
    var count = 0;
    function read(f) { return f.call; }
    var log = '';
    function check(f, expected) {
      log += read(f) === expected ? '+' : '-';
    }
    check(owns, original);
    check(owns, original);
    other.call = 10;
    check(other, 10);
    check(owns, original);
    owns.call = 11;
    check(owns, 11);
    Object.defineProperty(owns, 'call', {
      configurable: true, get: function () { count++; return 12; }
    });
    check(owns, 12);
    check(owns, 12);
    delete owns.call;
    check(owns, original);
    Function.prototype.call = 13;
    check(owns, 13);
    Function.prototype.call = original;
    check(owns, original);
    Object.setPrototypeOf(owns, { call: 14 });
    check(owns, 14);
    Object.setPrototypeOf(owns, Function.prototype);
    check(owns, original);
    console.log(log, count);
  `;
  const input = compileSource(source);
  assert.deepEqual(input.refused, []);
  const p = compileWhole(translate(input.program).module);
  assert.deepEqual([...p.rejected], []);
  assert.ok(p.image.has('HasOwnPropertyMap'), 'requires a unique tracked receiver map');
  const result = runWhole(p, 'native');
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, execFileSync(process.execPath, ['-e', source], { encoding: 'utf8' }));
});

test('iteration calls the evaluated method once and reads the current field after effects', () => {
  const source = `
    var owns = Object.prototype.hasOwnProperty, reads = 0;
    var o = { id: 7, title: 'ok' };
    function visit(props, method) {
      var text = '';
      try {
        for (var key in props) {
          if (method.call(props, key)) text += key + '=' + props[key] + ' ';
        }
      } catch (e) { text += e; }
      return text;
    }
    console.log(visit(o, owns));
    console.log(visit(o, function (k) { return k !== 'id'; }));
    Object.defineProperty(owns, 'call', {
      configurable: true, get: function () {
        reads++;
        if (reads === 2) throw 'stop';
        o.id = 'changed';
        return function (obj, key) { return arguments.length === 2; };
      }
    });
    console.log(visit(o, owns), reads);
    delete owns.call;
    var proto = { title: 'inherited' };
    var child = Object.create(proto);
    child.id = 1;
    console.log(visit(child, owns));

    // Even a true result from a replacement method is no field proof.
    function readAfterCall(obj, method) {
      for (var k in obj) if (method.call(obj, k)) return obj[k];
    }
    var x = { title: 'own' };
    console.log(readAfterCall(x, owns));
    console.log(readAfterCall(x, function (k) {
      delete this[k];
      return true;
    }));
  `;
  const input = compileSource(source);
  assert.deepEqual(input.refused, []);
  const p = compileWhole(translate(input.program).module, { ssrExperiments: ['iteration'] });
  assert.deepEqual([...p.rejected], []);
  assert.ok(p.tjs.fns.some(f => f.values().some(v => String(v.kind) === 'guarded_own_call')));
  const result = runWhole(p, 'native');
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, execFileSync(process.execPath, ['-e', source], { encoding: 'utf8' }));
});

test('profiled iterations resume with the original keys and the current field contents', () => {
  const source = `
    var owns = Object.prototype.hasOwnProperty, reads = 0;
    function mutate(o, key) {
      if (key === 'first') {
        o.first = 'tagged';
        delete o.second;
        o.added = 4;
        Object.defineProperty(o, 'last', {
          enumerable: true, configurable: true,
          get: function () { reads++; return 9; }
        });
      }
    }
    function visit(o) {
      var result = '';
      for (var key in o) {
        if (owns.call(o, key)) {
          mutate(o, key);
          result += key + '=' + o[key] + ' ';
        }
      }
      return result;
    }
    var text;
    for (var n = 0; n < ${HOT}; n++) {
      var a = { first: 1.5, second: 2, last: 3 };
      text = visit(a);
    }
    console.log(text, reads);
  `;
  const input = compileSource(source);
  assert.deepEqual(input.refused, []);
  const profile = recordProfile(translate(input.program).module, {
    global: Object.create(globalThis, { console: { value: { log() {} } } }),
  });
  const p = compileWhole(translate(input.program).module, { profile, ssrExperiments: ['iteration'] });
  assert.deepEqual([...p.rejected], []);
  assert.ok(p.names.includes('IterationNext'));
  assert.ok(p.tjs.fns.some(f => f.values().some(v => String(v.kind) === 'iteration_load' && v.attrs.bail)));
  const result = runWhole(p, 'native');
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, execFileSync(process.execPath, ['-e', source], { encoding: 'utf8' }));
});
