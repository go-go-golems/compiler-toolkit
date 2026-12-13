import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { compileSource, compileWhole, runWhole, translate } from '../src/index.ts';

test('pre-sized array stores preserve transitions and recheck inherited indices after evaluating the value', () => {
  const source = `
    'use strict';
    function children() {
      var a = Array(arguments.length);
      for (var i = 0; i < arguments.length; i++) a[i] = arguments[i];
      return a;
    }
    console.log(JSON.stringify(children(1, 2.5, { x: 3 })));
    console.log(JSON.stringify(children({ x: 1 }, 'two', 3)));
    var a = Array(3), calls = 0, seen;
    a[0] = 'first';
    function install() {
      Object.defineProperty(Array.prototype, '1', {
        configurable: true,
        set: function(v) { calls++; seen = this; this[2] = v; }
      });
      return 42;
    }
    a[1] = install();
    delete Array.prototype[1];
    console.log(calls, seen === a, 1 in a, a[2], a.length);
    var thrown = '';
    Object.defineProperty(Object.prototype, '0', {
      configurable: true, set: function(v) { throw v; }
    });
    try { children('stop', 'unused'); } catch (e) { thrown = e; }
    delete Object.prototype[0];
    console.log(thrown);
    var b = Array(3), blocked = false;
    Object.setPrototypeOf(b, Object.create(Array.prototype, { 0: {value: 7} }));
    try { b[0] = 42; } catch (e) { blocked = e instanceof TypeError; }
    console.log(blocked, b[0], b.length);
  `;
  const input = compileSource(source);
  assert.deepEqual(input.refused, []);
  const program = compileWhole(translate(input.program).module, { gc: { interval: 1, verify: true } });
  assert.deepEqual([...program.rejected], []);
  const result = runWhole(program, 'native');
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, execFileSync(process.execPath, ['-e', source], { encoding: 'utf8' }));
});
