import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, list, tuple } from '../src/index.ts';
import { compare, demo, reference } from './samples.ts';

const program = compile(demo);
test('match captured Elixir outcomes including deep recursion and failure categories', () => {
  compare(program, reference);
});

test('guard failure re-enters the ordered matcher with the original arguments', () => {
  assert.equal(program.run('sum', list(2n, 'skip', 5n), 0n), 7n);
  assert.throws(() => program.run('sum', 'nil', 0n), /no function clause matching in Demo.sum\/2/);
});

test('keep retains the same immutable list tail through a second allocation', () => {
  const result = program.run('keep_fixture');
  assert.deepEqual(result, tuple(tuple('saved', list(2n, 3n)), list('new', 2n, 3n)));
  assert.ok(result && typeof result === 'object' && 'items' in result);
  const [pair, cell] = result.items;
  assert.ok(pair && typeof pair === 'object' && 'items' in pair);
  assert.ok(cell && typeof cell === 'object' && 'head' in cell);
  assert.equal(pair.items[1], cell.tail);
  assert.ok(Object.isFrozen(cell) && Object.isFrozen(pair.items));
});

test('self recursion jumps to a header with block parameters, a non-tail call uses Ex call', () => {
  const sum = program.module.fn('sum/2');
  const header = sum.blocks.find(b => b.name === 'match')!;
  assert.equal(header.params.length, 2);
  assert.equal(header.preds.length, 3);
  assert.ok(!sum.blocks.flatMap(b => b.values()).some(v => v.kind === 'call'));
  assert.ok(program.module.fn('twice/1').blocks.flatMap(b => b.values()).some(v => v.kind === 'call'));
  assert.throws(() => program.run('twice', 0n), /undefined function Demo.twice\/1/);
});

test('case joins carry one value and branch locations survive workbench snapshots', () => {
  const fn = program.module.fn('classify/1');
  assert.ok(fn.blocks.some(b => b.params.length === 1 && b.preds.length === 4));
  const { ex, decisions } = program.snapshots('classify/1');
  assert.deepEqual(decisions.blocks.map(b => b.succs), ex.blocks.map(b => b.succs));
  assert.ok(decisions.lines.some(l => l.text.includes('is tuple/3') && l.loc?.startsWith('demo.ex:')));
  assert.ok(ex.lines.some(l => l.text.includes('item') && l.loc?.startsWith('demo.ex:')));
});

test('unsupported calls name the original form and position', () => {
  assert.throws(() => compile({ ...demo, clauses: [{ ...demo.clauses[0],
    body: [{ kind: 'call', name: 'unknown_macro', args: [], at: '2:25' }] }] }), /demo.ex:2:25 unsupported call unknown_macro/);
});

test('a name from another row is out of scope', () => {
  assert.throws(() => compile({ ...demo, clauses: [demo.clauses[1], { ...demo.clauses[2],
    body: [{ kind: 'var', name: 'h', at: '4:29' }] }] }), /demo.ex:4:29 unbound variable h/);
});
