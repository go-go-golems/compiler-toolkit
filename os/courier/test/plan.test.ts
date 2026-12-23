// What a plan finds, and what it refuses. Nothing here runs a guest.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid, writeMid } from '@go-go-golems/ctk-mid';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { planStops } from '../src/index.ts';
import type { Site } from '../src/index.ts';
import { assemble, calls, sum, wat } from '../examples/programs.ts';

const kept = (s: Site) => s.keeps.map(k => k.of).join(' ');

test('a frame keeps what the rest of its function uses, and no more', () => {
  const [outer, inner] = planStops(sum()).describe().sites;
  // outer(n): the multiplier, not n; inner(n): n, i and the sum after the addition
  assert.deepEqual([outer.name, outer.kind, outer.calls, outer.takes, kept(outer)], ['outer#0', 'call', ['inner'], ['i32'], 'i32.add']);
  assert.deepEqual([inner.name, inner.kind, inner.op, inner.takes, kept(inner)], ['inner#0', 'request', 'os.suspend', [], 'param arg i32.add']);
  // the same function with one more use of n after the call
  assert.equal(kept(planStops(sum({ late: true })).describe().sites[0]), 'param i32.add');
});

test('the frames inside a call are those of what it can reach, through a table and past tail calls', async () => {
  const { sites, entries } = planStops(await assemble('calls', calls)).describe();
  const by = (fn: string) => sites.filter(s => s.fn === fn);
  const [main] = entries;
  // $add cannot stop, so it is not listed; $chain ends in a tail call of $again
  const inside = by(main.fn)[0].calls;
  assert.equal(inside.length, 3);
  assert.ok(inside.every(f => by(f).length > 0));
  assert.equal(by(main.fn)[0].kind, 'call');
  assert.equal(sites.filter(s => s.kind === 'request').length, 3);
});

test('planning changes nothing, and the same text gives the same plan', async () => {
  const p = await wat('wc.wat');
  const before = writeMid(p.module, p.ir);
  const plan = planStops(p);
  const a = plan.describe();
  a.sites.length = 0;
  plan.lower();
  assert.equal(writeMid(p.module, p.ir), before);
  assert.deepEqual(plan.describe(), planStops(await wat('wc.wat')).describe());
  assert.notEqual(plan.describe().program, planStops(sum()).describe().program);
  assert.match(plan.help(), /f5#1 {2}requests os.read\(i32, i32, i32\) {2}keeps .* {2}waits for i32/);
});

const program = (body: (b: AnyBuilder, ask: number) => void): MidProgram => {
  const m = mid.program();
  const ask = m.importFunction('os', 'ask', [], ['i32']), f = m.declare('f', [], []);
  m.define(f, b => body(b, ask));
  m.exportFunction('f', f);
  return m.finish();
};
const refusals: [string, () => MidProgram | Promise<MidProgram>, RegExp][] = [
  ['a growing memory', () => assemble('t', '(module (memory 1) (func (export "f") (drop (memory.grow (i32.const 1)))))'), /f\d+: memory.grow: the memory must keep its size/],
  ['an imported memory', () => assemble('t', '(module (import "os" "m" (memory 1)))'), /import os.m: only functions can be imported/],
  ['a start function', () => assemble('t', '(module (func $f) (start $f))'), /a start function is not supported/],
  ['a table that changes', () => assemble('t', '(module (table $t 1 funcref) (elem declare func $f) (func $f (export "f") (table.set $t (i32.const 0) (ref.func $f))))'), /table.set: tables must not change/],
  ['an import in a table', () => assemble('t', '(module (import "os" "ask" (func $a)) (table funcref (elem $a)))'), /the import os.ask has its address taken/],
  ['a tail call of an import', () => assemble('t', '(module (import "os" "ask" (func $a)) (func (export "f") (return_call $a)))'), /a tail call of the import os.ask/],
  ['an exported import', () => assemble('t', '(module (import "os" "ask" (func $a)) (export "a" (func $a)))'), /export a is an import/],
  ['a vector kept across a request', () => assemble('t', '(module (import "os" "ask" (func $a)) (memory 1) (func (export "f") (local $v v128) (local.set $v (v128.load (i32.const 0))) (call $a) (v128.store (i32.const 16) (local.get $v))))'), /\(v128.load\) is a v128 kept across/],
  ['a pointer kept across a request', () => program((b, ask) => {
    const fp = b['frame.enter'](), x = b.call({ func: ask, ty: 'i32' });
    b['i32.store'](b['stack.slot'](fp, { size: 4, align: 4 }), x, { offset: 0, align: 2 });
    b['frame.leave'](fp);
    b.ret();
  }), /is a ptr kept across .*: legalize the program first/],
];
for (const [what, make, message] of refusals) test(`refused: ${what}`, async () => {
  const p = await make();
  assert.throws(() => planStops(p), message);
});

test('every reason for a refusal is given at once', async () => {
  const p = await assemble('t', '(module (import "os" "ask" (func $a)) (memory 1) (func $f (drop (memory.grow (i32.const 1)))) (export "a" (func $a)) (start $f))');
  assert.throws(() => planStops(p), (e: Error) => e.message.split('\n').length === 4);
});
