// What happened to a function between two snapshots, from the identities and history the toolkit records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Fn } from '@go-go-golems/compiler-toolkit';
import { changedTokens, compare, tokens, track, usersOf } from '../src/compare.ts';
import type { Comparison } from '../src/compare.ts';
import type { IRSnapshot } from '../src/adapter.ts';
import { printFunction, Tracer } from '../src/trace.ts';

const ops = (name: string) => tk.ir(name).use(tk.frag.cfg)
  .op('const', { attrs: { value: 'i32' } })
  .op('add', { args: 2 })
  .op('mul', { args: 2 });
const A = ops('a');
const B = ops('b');

/** (x + 0) * x, with the constant in the middle */
function program() {
  const mod = A.module();
  mod.fn('f', ['x'], (b, x) => {
    const zero = b.const(0);
    const sum = b.add(x, zero);
    b.ret(b.mul(sum, x));
  });
  return mod;
}
const fold = tk.pass('fold').run(f => {
  const add = f.values('add')[0];
  if (add) add.replaceWith(f.params[0]);
});
const snaps = (run: (mod: ReturnType<typeof program>) => void): IRSnapshot[] => {
  const tracer = new Tracer(['f'], s => s, f => f.ir.name);
  const mod = program();
  tk.instrument(tracer.instruments(), () => run(mod));
  return tracer.result().functions.f.flatMap(s => (s.ir ? [s.ir] : []));
};
const kinds = (c: Comparison, a: IRSnapshot, b: IRSnapshot) =>
  c.rows.filter(r => r.kind !== 'same' || r.moved).map(r => `${r.moved ? 'moved ' : ''}${r.kind} ${(r.b === undefined ? a.lines[r.a!] : b.lines[r.b]).text.trim()}`);

test('an erased value names its replacement, and its user shows the new operand', () => {
  const [a, b, c] = snaps(m => m.apply(tk.seq(fold, tk.std.dce)));
  const first = compare(a, b);
  assert.ok(first.recorded);
  assert.deepEqual(kinds(first, a, b), ['removed %2 = add %x, %1', 'changed %3 = mul %x, %x']);
  const add = a.lines.find(l => l.text.includes('add'))!;
  assert.deepEqual(b.events![add.id!], ['fold: replaced by %x']);
  // nothing was recorded on the multiplication: its operand changed because the addition was replaced
  assert.equal(b.events![a.lines.find(l => l.text.includes('mul'))!.id!], undefined);
  assert.deepEqual(kinds(compare(b, c), b, c), ['removed %1 = const 0']);
  assert.match(c.events![a.lines.find(l => l.text.includes('const'))!.id!][0], /dce: erased/);
});

/** rebuild every value in another IR after some filler, so every number changes */
const rebuild = (mod: ReturnType<typeof program>, origins: boolean) => {
  const out = B.module();
  out.fn('f', ['y'], (b, y) => {
    const src = mod.fn('f');
    const map = new Map<unknown, unknown>([[src.params[0], y]]);
    b.const(7);
    for (const v of src.values()) {
      if (origins) b.origin(v as never);
      const args = v.args.map(a => map.get(a));
      const make = (b as unknown as Record<string, (...a: unknown[]) => unknown>)[v.kind];
      map.set(v, make.call(b, ...args, ...(v.kind === 'const' ? [{ value: 0 }] : [])));
    }
  });
  return out;
};

test('a rebuild that renumbers every value changes nothing', () => {
  const mod = program();
  const a = printFunction(mod.fn('f') as Fn<any>, 'a');
  const b = printFunction(rebuild(mod, true).fn('f') as Fn<any>, 'b');
  const c = compare(a, b);
  assert.deepEqual(kinds(c, a, b), ['added %1 = const 7']);
  assert.equal(c.rows.filter(r => r.renumbered).length, 4);
  // text alone calls each of them a change
  assert.equal(compare(a, b, false).recorded, false);
  assert.ok(compare(a, b, false).counts.added > 3);
});

test('without origins there is no claim: the text is compared, and says so', () => {
  const mod = program();
  const a = printFunction(mod.fn('f') as Fn<any>, 'a');
  const b = printFunction(rebuild(mod, false).fn('f') as Fn<any>, 'b');
  assert.equal(compare(a, b).recorded, false);
});

const snap = (lines: [string, number?, number[]?][], events?: IRSnapshot['events']): IRSnapshot => ({
  fn: 'f', ir: 'a', blocks: [{ name: 'entry', line: 1, succs: [] }], ...(events ? { events } : {}),
  lines: [{ text: 'fn f() {' }, { text: '  entry:', block: 0 }, ...lines.map(([text, id, from]) => ({ text: '    ' + text, block: 0, id, ...(from ? { from } : {}), ref: /^%\S+/.exec(text)?.[0] ?? text.split(' ')[0] })), { text: '}' }],
});

test('a number given to another value is not the old operand', () => {
  const a = snap([['%1 = const 1', 1], ['ret %1', 2]]);
  const b = snap([['%1 = const 9', 3], ['ret %1', 2]]);
  assert.deepEqual(kinds(compare(a, b), a, b), ['removed %1 = const 1', 'added %1 = const 9', 'changed ret %1']);
});

test('a moved value is one move, and the rest stays in place', () => {
  const a = snap([['%1 = const 1', 1], ['%2 = const 2', 2], ['%3 = const 3', 3], ['ret %1', 4]]);
  const b = snap([['%2 = const 2', 2], ['%3 = const 3', 3], ['%1 = const 1', 1], ['ret %1', 4]]);
  const c = compare(a, b);
  assert.deepEqual(kinds(c, a, b), ['moved same %1 = const 1']);
  assert.equal(c.counts.moved, 1);
});

test('one value that became several pairs with one of them and the rest name it', () => {
  const a = snap([['%1 = wide.add %0, %0', 1], ['ret %1', 2]]);
  const b = snap([['%1 = copy %0', 3, [1]], ['%2 = helper __add(%1)', 4, [1]], ['%3 = proj %2', 5, [1]], ['ret %3', 6, [2]]]);
  const c = compare(a, b);
  assert.equal(c.rows[c.rowOfA[2]].b, 3);
  assert.deepEqual(c.rows.filter(r => r.kind === 'added').map(r => r.origin), [2, 2]);
});

test('a value is followed back to its origin, through its replacement and to its end', () => {
  const steps = [
    snap([['%1 = const 1', 1], ['%2 = add %1, %1', 2], ['ret %2', 3]]),
    snap([['%4 = const 2', 4], ['ret %4', 3]], { 2: ['fold: replaced by %4'], 4: ['created by fold'] }),
    snap([['%4 = const 2', 4], ['ret %4', 3]]),
    snap([['ret 2', 3]], { 4: ['dce: erased'] }),
    snap([['ret 2', 3]]),
  ].map((s, step) => ({ step, snap: s }));
  assert.deepEqual(track(steps, 0, 3).map(t => [t.did, t.line]), [['start', 3], ['replaced', 2], ['same', 2], ['removed', undefined], ['absent', undefined]]);
  // the constant was new in the second snapshot
  assert.deepEqual(track(steps, 2, 2).map(t => t.did), ['absent', 'created', 'same', 'removed', 'absent']);
  // a terminator is followed too, although it prints no number
  assert.deepEqual(track(steps, 4, 2).map(t => t.did), ['start', 'changed', 'same', 'changed', 'same']);
});

test('the changed tokens leave out spaces and renumbered operands', () => {
  const a = tokens('%4, %10');
  const b = tokens('%8, %35');
  assert.equal(a.join(''), '%4, %10');
  const d = changedTokens(a, b, new Map([['%4', '%8']]));
  assert.deepEqual(a.filter((_, i) => d.a[i]), ['%10']);
  assert.deepEqual(b.filter((_, i) => d.b[i]), ['%35']);
});

test('users are found by whole refs', () => {
  const s = snap([['%1 = const 1', 1], ['%12 = const 2', 2], ['%3 = add %12, %12', 3], ['ret %1', 4]]);
  assert.deepEqual(usersOf(s, '%1'), [5]);
  assert.deepEqual(usersOf(s, '%12'), [4]);
});
