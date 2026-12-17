import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { native, onInstall, restore, Session, type NativeLink, type ProgramSource } from '../src/index.ts';
import { web } from './native-web.ts';

function fixture() {
  const s = new Session();
  try {
    s.evaluate('(defun left-end (x) (right-end (1+ x)))', 'pair.lisp');
    s.evaluate('(defun center (x) (values (- x) x))', 'center.lisp');
    s.evaluate('(defun right-end (x) (* x x))', 'pair.lisp');
    s.evaluate('(defun other-end (x) (left-end x))', 'other.lisp');
    return s.image().entry('COMMON-LISP-USER', 'OTHER-END').save();
  } finally { s.close(); }
}

test('source installation is sequential and grouping is limited to restored pools', t => {
  const linked: number[] = [];
  const compiler = native((program, words) => {
    linked.push(words.length);
    return web(program, words);
  });
  const plan = onInstall(source => {
    assert.equal(source.file, 'inputs');
    assert.equal(source.program, undefined);
    return compiler;
  }).when(unit => unit.file === 'inputs').groupBy(() => assert.fail('source grouping'));
  const s = new Session().use(plan);
  t.after(() => s.close());
  s.evaluate('(defun prior (x) (+ 10 x)) (defparameter *saved* (prior 32))', 'inputs');
  s.evaluate('(defun prior (x) (+ 20 x))', 'skip');
  assert.deepEqual(s.evaluate('(values *saved* (prior 32))'), [42n << 1n, 52n << 1n]);
  assert.deepEqual(linked, [2, 1]);
});

for (const [name, link] of [['native', nativeWindow], ['web', web]] as const)
  test(name + ' groups nonadjacent pools, observes local ids and holds shared code until the last release', t => {
    const image = fixture(), linked: number[] = [], closed: number[] = [], keys: string[] = [];
    const tracked: NativeLink = (program, words) => {
      const owned = link(program, words);
      linked.push(owned.bytes);
      return {
        bytes: owned.bytes, invoke: owned.invoke,
        close() { closed.push(owned.bytes); owned.close(); },
      };
    };
    const events = new Set<string>();
    const plan = onInstall(native(tracked).observe(e => {
      assert.equal(e.id, 1);
      events.add(e.file);
    }));
    assert.deepEqual(plan.describe(), { filtered: false, grouped: false, dynamic: false });
    plan.when(source => ['pair.lisp', 'center.lisp'].includes(source.file)).groupBy(source => {
      // Current restore has already captured both callbacks.
      plan.when(() => false).groupBy(() => assert.fail('edited during restore'));
      keys.push(source.file);
      return source.file;
    });
    assert.deepEqual(plan.describe(), { filtered: true, grouped: true, dynamic: false });
    assert.match(plan.help().summary, /grouping/);
    assert.equal(keys.length + linked.length, 0);
    const s = restore(image, receiver => receiver.use(plan));
    t.after(() => s.close());
    const w = s.world, h = w.heap;
    assert.deepEqual(keys, ['pair.lisp', 'center.lisp', 'pair.lisp']);
    assert.equal(linked.length, 2);
    assert.equal(events.size, 0);
    const stats = () => { h.collect(); return s.describe().native; };
    assert.equal(stats().linked, 2);
    assert.equal(stats().liveBytes, linked[0] + linked[1]);
    assert.deepEqual(s.start(h.integer(4n)), [h.integer(25n)]);
    assert.deepEqual(s.call(w.intern('CENTER'), h.integer(8n)), [h.integer(-8n), h.integer(8n)]);
    assert.deepEqual(events, new Set(['pair.lisp', 'center.lisp']));
    const left = w.symbol(w.intern('LEFT-END')).function.get();
    const drop = h.roots(() => [left]);
    s.use().evaluate('(defun left-end (x) (- x)) (defun right-end (x) (+ 10 x))');
    assert.equal(stats().released, 0);
    assert.deepEqual(s.call(left, h.integer(4n)), [h.integer(15n)]);
    assert.deepEqual(s.start(h.integer(4n)), [h.integer(-4n)]);
    assert.equal(closed.length, 0);
    drop();
    assert.equal(stats().released, 1);
    assert.equal(stats().liveBytes, linked[1]);
    assert.deepEqual(closed, [linked[0]]);
    assert.deepEqual(s.call(w.intern('CENTER'), h.integer(6n)), [h.integer(-6n), h.integer(6n)]);
    s.close();
    assert.deepEqual(closed, linked);
    assert.equal(s.describe().native.liveBytes, 0);
  });

test('a later group failure releases every completed library exactly once', () => {
  let opened = 0, closed = 0;
  const plan = onInstall(native((program, words) => {
    if (opened++) throw Error('later preparation failed');
    const target = web(program, words);
    return { ...target, close() { closed++; target.close(); } };
  })).when(source => ['pair.lisp', 'center.lisp'].includes(source.file)).groupBy(source => source.file);
  assert.throws(() => restore(fixture(), receiver => receiver.use(plan)), /later preparation failed/);
  assert.equal(opened, 2);
  assert.equal(closed, 1);
});

test('same labels partition by backend and preserve first accepted group order', () => {
  const links: string[] = [], releases: string[] = [], visits: string[] = [];
  const target = (name: string) => native((program, words) => {
    links.push(name);
    const handle = web(program, words);
    return { ...handle, close() { releases.push(name); handle.close(); } };
  }).observe(e => {
    if (e.entry === 0) visits.push(name + ' ' + e.file);
  });
  const a = target('a'), b = target('b');
  let last: ProgramSource | undefined;
  const schedule: string[] = [];
  const plan = onInstall(unit => {
    assert.equal(unit, last);
    schedule.push('backend ' + unit.file);
    return unit.file === 'center.lisp' ? b : a;
  }).when(unit => {
    last = unit;
    return ['pair.lisp', 'center.lisp', 'other.lisp'].includes(unit.file);
  }).groupBy(unit => {
    assert.equal(unit, last);
    schedule.push('label ' + unit.file);
    return unit.file === 'other.lisp' ? 'other' : 'same';
  });
  assert.deepEqual(plan.describe(), { filtered: true, grouped: true, dynamic: true });
  assert.match(plan.help().summary, /per accepted program/);
  assert.deepEqual(schedule, []);
  const s = restore(fixture(), receiver => receiver.use(plan));
  try {
    assert.deepEqual(schedule, ['pair.lisp', 'center.lisp', 'pair.lisp', 'other.lisp']
      .flatMap(file => ['backend ' + file, 'label ' + file]));
    assert.deepEqual(links, ['a', 'b', 'a']);
    assert.deepEqual(visits, []);
    const { heap: h } = s.world;
    assert.deepEqual(s.start(h.integer(3n)), [h.integer(16n)]);
    assert.deepEqual(s.call(s.world.intern('CENTER'), h.integer(1n)), [h.integer(-1n), h.integer(1n)]);
    assert.deepEqual(visits, ['a other.lisp', 'a pair.lisp', 'a pair.lisp', 'b center.lisp']);
    assert.equal(s.describe().native.linked, 3);
  } finally { s.close(); }
  assert.deepEqual(releases.sort(), ['a', 'a', 'b']);
  assert.equal(s.describe().native.liveBytes, 0);
});
