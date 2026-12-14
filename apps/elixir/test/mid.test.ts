import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instantiate } from '@go-go-golems/ctk-run';
import { midStrategy } from '@go-go-golems/ctk-mid';
import { compiler, lower, midSession, wasmSession } from '../src/mid/index.ts';
import { nativeSession } from '../src/native.ts';
import { decode, encode, list } from '../src/index.ts';
import { demo, example, reference } from './samples.ts';

test('Mid accepts direct and mutually recursive tail calls', () => {
  const { program, atoms } = lower(demo);
  const instance = instantiate(program);
  assert.deepEqual(instance.invoke('inc/1', [41 << 2]), [42 << 2]);
  assert.deepEqual(instance.invoke('even/1', [2001 << 2]), [atoms.intern('false')]);
});

for (const [engine, create] of Object.entries({ mid: midSession, wasm: wasmSession, native: nativeSession })) {
  test(engine + ' matches BEAM with collection at every allocation', () => {
    for (const specialize of [false, true]) {
      const program = lower(demo, { stress: true, specialize });
      const instance = create(program);
      try {
        for (const sample of reference.samples) {
          const invoke = () => instance.run(sample.name, ...sample.args.map(decode));
          const label = JSON.stringify(sample);
          if ('error' in sample) assert.throws(invoke, { name: sample.error }, label);
          else assert.deepEqual(encode(invoke()), sample.value, label);
          assert.equal(instance.statistics().sp, 0, label);
        }
        const pair = instance.run('keep_fixture');
        assert.ok(pair && typeof pair === 'object' && 'items' in pair);
        const [saved, cell] = pair.items;
        assert.ok(saved && typeof saved === 'object' && 'items' in saved);
        assert.ok(cell && typeof cell === 'object' && 'head' in cell);
        assert.equal(saved.items[1], cell.tail);
        assert.ok(instance.statistics().moves > 0);
      } finally {
        if ('close' in instance && typeof instance.close === 'function') instance.close();
      }
    }
  });
}

const allocation = JSON.parse(example('allocation.json'));

test('local replacements preserve operand errors and remove three allocations per iteration', () => {
  for (const specialize of [false, true]) {
    const compiled = lower(allocation, { specialize, stress: true, space: 64 });
    const machine = wasmSession(compiled);
    const n = 12;
    assert.equal(machine.run('walk', BigInt(n), 0n), BigInt(n * (n + 1) / 2));
    assert.equal(machine.statistics().allocations, specialize ? 0 : n * 3);
    assert.throws(() => machine.run('first_error', 'bad'), { name: 'ArithmeticError' });
    assert.throws(() => machine.run('wrong'), { name: 'BadArityError' });
    assert.equal(machine.run('guarded', 1n), 'ok');
  }
});

test('space for two cons cells permits churn, but not three retained cells', () => {
  const machine = wasmSession(lower(allocation, { space: 24 }));
  assert.deepEqual(machine.run('churn', 20n, null), list(1n));
  assert.ok(machine.statistics().collections > 0);
  assert.deepEqual(machine.run('retain', 2n, null), list(1n, 2n));
  assert.throws(() => machine.run('retain', 3n, null), { name: 'RuntimeError' });
  assert.throws(() => machine.run('churn', 0n, list(1n, 2n, 3n)), { name: 'RuntimeError' });
});

test('list results can exceed the host recursion limit', () => {
  const n = 1 << 14;
  const machine = wasmSession(lower(allocation, { space: n * 12 }));
  const value = encode(machine.run('retain', BigInt(n), null));
  assert.equal(value[0], 'list');
  assert.equal(value[1].length, n);
  assert.deepEqual(value[1][n - 1], ['integer', String(n)]);
});

test('native mutual tail transfers remain bounded past a million calls', () => {
  const machine = nativeSession(lower(demo));
  try {
    for (const depth of [1n, 1n << 10n, 1n << 20n]) {
      assert.equal(machine.run('even', depth), depth % 2n ? 'false' : 'true');
      assert.equal(machine.statistics().sp, 0);
    }
  } finally {
    machine.close();
  }
});

test('inspect Ex, vary specialization and Mid policy, then replace the normalized module', () => {
  const g = compiler(allocation, { stress: true, specialize: false });
  assert.deepEqual(g.stages().filter(stage => stage.label).map(stage => stage.name), ['ex', 'mid']);
  assert.ok(g.stages().every(s => s.help().summary && s.runs === 0));
  assert.match(g.stages().get('ex').help({ fn: 'walk/2' }).detail!, /walk\/2/);
  const ex = g.get('ex');
  assert.equal(ex.run('walk', 12n, 0n), 78n);
  assert.ok(ex.snapshots('walk/2').ex.lines.length);
  assert.equal(g.runs('mid'), 0);
  assert.equal(g.runs('replacements'), 0);
  const original = g.get('mid');
  assert.equal(original.ex, ex);
  const first = midSession(original);
  assert.equal(first.run('walk', 12n, 0n), 78n);
  assert.equal(first.statistics().allocations, 36);
  assert.ok(first.statistics().collections > 0);
  assert.equal(first.statistics().sp, 0);
  assert.throws(() => first.run('missing', 'ok'), /undefined function/);
  assert.throws(() => ex.run('missing', 'ok'), /undefined function/);
  const second = midSession(g.set('specialize', true).get('mid'));
  assert.equal(second.run('walk', 12n, 0n), 78n);
  assert.equal(second.statistics().allocations, 0);
  assert.equal(g.runs('replacements'), 2);
  const baseline = g.set('heap', { stress: true, space: 64 }).set('midStrategy', 'baseline').get('mid');
  assert.ok(baseline.roots.stores > 0);
  assert.equal(midSession(baseline).run('walk', 12n, 0n), 78n);
  const events: string[] = [];
  const audit = midStrategy('audit').observe(e => events.push(e.slot));
  assert.throws(() => midSession(g.set('midStrategy', audit).get('mid')).run('first_error', 'bad'), { name: 'ArithmeticError' });
  assert.ok(events.length);
  assert.equal(g.runs('replacements'), 2);
  assert.equal(g.runs('ex'), 1);
  assert.equal(g.get('ex'), ex);
  g.set('source', demo);
  assert.equal(g.get('ex').run('inc', 41n), 42n);
  assert.equal(g.runs('ex'), 2);
  assert.equal(g.runs('mid'), 4);
  assert.equal(first.run('walk', 12n, 0n), 78n);
});

test('host-only atoms stay in the session that supplied them', () => {
  const program = compiler(demo).get('mid');
  const left = midSession(program), right = midSession(program);
  const before = program.atoms.names.slice();
  for (const [vm, atom] of [[left, 'only_left'], [right, 'only_right'], [left, 'only_left']] as const)
    assert.equal(vm.run('sum', null, atom), atom);
  assert.deepEqual(program.atoms.names, before);
});
