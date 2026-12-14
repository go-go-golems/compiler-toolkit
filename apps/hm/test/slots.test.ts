import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hm } from '@go-go-golems/ctk-hm';
import { decoder, withSlots } from '../examples/allocate.ts';

test('the opcode decoder covers the instruction set without shadowed rows', () => {
  const coverage = decoder.get('coverage');
  assert.equal(coverage.exhaustive,true);
  assert.deepEqual(coverage.redundant,[]);
});

test('a dead store still conflicts with a live slot and a dead input can be reused', () => {
  const g = withSlots(hm.compiler('let x = 41 in let dead = 9 in let z = x + 1 in z'));
  const original = g.get('closures');
  const { program, frames } = g.get('allocation');
  assert.equal(hm.run(program),42);
  assert.equal(hm.run(original),42);
  assert.equal(frames[0].before,3);
  assert.equal(frames[0].after,2);
  assert.equal(new Set(original.entry.instructions.flatMap(i => i.op === 'bind' ? [i.index] : [])).size,3);
});

test('both branch successors, captured values and recursive activations retain their values', () => {
  const g = withSlots(hm.compiler(`
    let rec sum = fun n ->
      let a = n + -1 in let b = a + 1 in
      if b == 0 then 0 else b + sum a
    in fun flag ->
      let x = sum 5 in let y = x + 1 in let z = y + 1 in
      let f = fun k -> if flag then k + x else k + z in
      let x = 3 in (f x, f z)
  `));
  const { program, frames } = g.get('allocation');
  assert(frames.some(f => f.after < f.before));
  for (const flag of [true,false]) {
    const args = [flag];
    assert.deepEqual(hm.run(program,{args}),flag ? [18,32] : [20,34]);
    assert.deepEqual(hm.run(g.get('closures'),{args}),hm.run(program,{args}));
  }
  g.set('source','let id = fun x -> x in (id 21, id true)');
  assert.deepEqual(hm.run(g.get('allocation').program),[21,true]);
});

test('allocation preserves every read sequence of three locals in both conditional arms', () => {
  const names = ['x','y','z'];
  const values = [2,5,11];
  for (const a of names) for (const b of names) for (const c of names) {
    const g = withSlots(hm.compiler(`fun flag ->
      let x = 2 in let y = 5 in let z = 11 in if flag then (${a},${b}) else (${b},${c})`));
    for (const flag of [false,true]) {
      const expected = (flag ? [a,b] : [b,c]).map(name => values[names.indexOf(name)]);
      assert.deepEqual(hm.run(g.get('allocation').program,{args:[flag]}),expected);
    }
  }
});

test('the slot example reuses locals and executes the new entry', async () => {
  const { execFileSync } = await import('node:child_process');
  const output = execFileSync(process.execPath,['--conditions=ctk-source','examples/slots.ts'],{encoding:'utf8'});
  assert.match(output,/\[ 15, 17 \]/);
});
