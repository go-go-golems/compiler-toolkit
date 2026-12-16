import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, printer, Session, World } from '../src/index.ts';
import { Machine } from '../src/world/machine.ts';
import { Platform } from '../src/world/platform.ts';

const stress = () => new World(new Heap({ verify: true, stress: true }));

test('host facts are explicit per session and passive inspection cannot resolve a module', () => {
  const s = new Session(stress());
  try {
    const show = printer(s.world);
    const run = (text: string) => s.evaluate(text).map(x => show.print(x));
    const visits: string[] = [];
    const platform = s.platform().identify('MACHINE-INSTANCE', 'unit')
      .identify('SOFTWARE-VERSION', '6').identify('LONG-SITE-NAME', 'Example')
      .modules(name => { visits.push(name); return undefined; })
      .doc(({ params }) => ({ summary: params.identity['MACHINE-INSTANCE'] + ' test environment' }));
    assert.equal(platform.help().summary, 'unit test environment');
    const description = platform.describe();
    description.identity['MACHINE-INSTANCE'] = 'changed';
    assert.equal(description.moduleLookup, true);
    assert.deepEqual(run('(values (lisp-implementation-type) (lisp-implementation-version) (machine-instance) ' +
      '(software-version) (machine-version) (short-site-name) (long-site-name))'),
      ['"CTK"', '"0.1.0"', '"unit"', '"6"', 'NIL', 'NIL', '"Example"']);
    if (process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch))
      assert.deepEqual(run('(values (machine-type) (software-type))'), [process.arch === 'x64' ? '"X86-64"' : '"ARM64"', '"Linux"']);
    const { world: w } = s;
    assert.throws(() => platform.install(w.uninterned('TEMP'), 0, () => []), /interned name/);
    platform.install(w.intern('ECHO-HOST'), [1, 2], args => {
      w.heap.collect();
      return args;
    });
    assert.deepEqual(run('(echo-host (list 4) 7)'), ['(4)', '7']);
    assert.deepEqual(run('(handler-case (echo-host) (error () :arity))'), [':ARITY']);
    assert.deepEqual(visits, []);
    assert.deepEqual(run("(handler-case (require :missing) (error () :missing))"), [':MISSING']);
    assert.deepEqual(visits, ['MISSING']);
    s.world.heap.verify();
    if (false) {
      // @ts-expect-error implementation identity is owned by the compiler
      platform.identify('LISP-IMPLEMENTATION-TYPE', 'other');
    }
  } finally { s.close(); }
});

test('module names are case sensitive, dynamically bound, and checked before selecting paths', () => {
  const s = new Session(stress());
  try {
    const show = printer(s.world);
    const run = (text: string) => s.evaluate(text).map(x => show.print(x));
    s.platform().modules(() => { throw Error('unexpected lookup'); });
    assert.deepEqual(run('(let ((*modules* nil)) (provide :ab) (provide "AB") (provide "ab") ' +
      '(values *modules* (require :ab) (require "ab" "absent.lisp")))'), ['("ab" "AB")', 'NIL', 'NIL']);
    assert.deepEqual(run('*modules*'), ['NIL']);
    assert.deepEqual(run('(provide #\\A) (provide (make-array 2 :element-type \'character :initial-contents "AB" :fill-pointer 1)) *modules*'), ['("A")']);
    s.world.heap.collect();
    s.world.heap.verify();
  } finally { s.close(); }
});

test('REQUIRE calls the same machine LOAD in path order, retaining pending paths through collection', () => {
  const w = stress(), m = new Machine(w), h = w.heap;
  const platform = new Platform(w, m);
  const seen: string[] = [];
  h.scope(keep => {
    const paths = keep(h.scope(tmp =>
      h.cons(tmp(h.string('second.lisp')), h.cons(h.string('third.lisp'), w.nil))));
    m.define('LOAD', 1, ([x]) => {
      seen.push(h.text(x));
      if (seen.length === 2) h.set(paths, 1, w.nil);
      h.collect();
      return [w.t];
    });
    const name = w.keyword('SAMPLE');
    platform.modules(x => x === 'SAMPLE' ? ['first.lisp'] : undefined);
    m.call(w.cl('REQUIRE'), [name]);
    m.call(w.cl('REQUIRE'), [name, paths]);
    m.call(w.cl('REQUIRE'), [name, h.string('fourth.lisp')]);
    assert.deepEqual(seen, ['first.lisp','second.lisp','third.lisp','fourth.lisp']);
  });
  h.verify();
  m.close();
});
