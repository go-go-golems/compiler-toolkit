import { fromCore } from '../src/world/bytecode.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { equal } from '../src/world/equality.ts';
import { hashCode } from '../src/world/hashing.ts';
import { Heap } from '../src/world/heap.ts';
import { list } from '../src/world/list.ts';
import { Machine } from '../src/world/machine.ts';
import { installPathnames } from '../src/world/path-operations.ts';
import { components, isPathname, marker, namestring, parse, parsePathname, pathname, pathnameText } from '../src/world/pathnames.ts';
import { enough, matches, merge, translate } from '../src/world/path-pattern.ts';
import { UnitBuilder } from '../src/world/unit.ts';
import { World } from '../src/world/world.ts';

test('preserve component identity, exact versions and sharing across compiled worlds', () => {
  const w = new World(new Heap({ stress: true, verify: true })), h = w.heap;
  h.scope(keep => {
    const path = 'HOST:;LIB;EXAMPLE.LISP.123456789012345678901234567890';
    const x = keep(parsePathname(w, path.toLowerCase())), y = keep(parsePathname(w, path));
    assert.ok(equal(w, 'EQUAL', x, y));
    assert.equal(pathnameText(w, x), path);
    const physical = parse('/path/file.ext');
    const a = keep(pathname(w, physical)), b = keep(pathname(w, { ...physical, version: marker('UNSPECIFIC') }));
    assert.equal(pathnameText(w, a), pathnameText(w, b));
    assert.equal(equal(w, 'EQUAL', a, b), false);
    assert.equal(equal(w, 'EQUALP', a, parsePathname(w, '/path/File.ext')), false);
    const pair = keep(h.cons(x, x)), builder = new UnitBuilder(w, 'paths.lisp');
    for (const value of [pair, b]) builder.add(fromCore({ bindings: [], lambdas: [{
      params: { required: [], optional: [], aux: [], allowOtherKeys: false }, captures: [],
      body: { tag: 'literal', value, context: 'all', span: { file: 'paths.lisp', start: 0, end: 1 } },
    }] }));
    const target = new World(new Heap({ stress: true, verify: true })), th = target.heap;
    builder.finish().instantiate(target, graph => {
      const body = graph.get('core').lambdas[0].body;
      assert(body.tag === 'literal');
      const root = body.value;
      th.collect();
      if (isPathname(target, root)) assert.deepEqual(components(target, root), components(w, b));
      else {
        const loaded = th.get(root, 0);
        assert.equal(loaded, th.get(root, 1));
        assert.equal(pathnameText(target, loaded), path);
        for (const test of ['SXHASH', 'EQUAL', 'EQUALP'] as const)
          assert.equal(hashCode(target, test, loaded), hashCode(w, test, x));
      }
    });
  });
});

test('merge, enough names, recursive wildcards and captures operate on components', () => {
  const defaults = parse('/a/b/file.txt');
  assert.equal(namestring(merge(parse('part'), defaults)), '/a/b/part.txt');
  assert.equal(enough(parse('/a/b/other.ext'), defaults), 'other.ext');
  for (const dir of ['', 'a/', 'a/b/', 'a/b/c/']) {
    const p = parse('/old/' + dir + 'lib-hello.x');
    const from = parse('/old/**/lib-*.x');
    assert.ok(matches(p, from));
    assert.equal(namestring(translate(p, from, parse('/new/**/unit-*.o'))), '/new/' + dir + 'unit-hello.o');
    assert.equal(matches(parse('/old/' + dir + 'lib-hello.xx'), from), false);
  }
  assert.equal(namestring(translate(parse('SYS:SRC;UTIL;ABC.LISP.3'), parse('SYS:SRC;**;*.*.*'),
    parse('/work/**/*.*'))), '/work/util/abc.lisp');
  assert.throws(() => parse('SYS:BAD SPACE.LISP.1'), /invalid logical/);
});

test('dynamic defaults, host translation chains and indexed parsing operate in the VM', () => {
  const w = new World(new Heap({ stress: true, verify: true })), h = w.heap;
  const m = new Machine(w);
  installPathnames(w, m, { file: () => undefined });
  const call = (name: string, ...args: bigint[]) => m.call(w.cl(name), args);
  h.scope(keep => {
    const text = (s: string) => keep(h.string(s));
    const path = (s: string) => keep(parsePathname(w, s));
    const set = w.setter(w.cl('LOGICAL-PATHNAME-TRANSLATIONS'));
    function translations(host: string, ...rules: [string, string][]) {
      const value = keep(list(h, rules.map(([a, b]) => keep(list(h, [text(a), text(b)])))));
      assert.deepEqual(m.call(set, [value, text(host)]), [value]);
    }
    const special = w.cl('*DEFAULT-PATHNAME-DEFAULTS*');
    m.withBinding(special, path('/base/default.txt'), () => {
      assert.equal(pathnameText(w, call('MERGE-PATHNAMES', text('sub/new'))[0]), '/base/sub/new.txt');
    });
    const [parsed, end] = call('PARSE-NAMESTRING', text('😀/data/file.xyz!'), w.nil, m.value(special),
      w.keyword('START'), h.integer(1n), w.keyword('END'), h.integer(15n));
    assert.equal(pathnameText(w, parsed), '/data/file.xyz');
    assert.equal(h.integerValue(end), 15n);
    translations('lib', ['SRC;**;*.*.*', 'BUILD:**;*.*.*'], ['**;*.*.*', '/fallback/**/*.*']);
    translations('BUILD', ['**;*.*.*', '/output/**/*.*']);
    h.collect();
    for (const [full, expected] of [
      ['lib:src;util;Main.lisp.1', '/output/util/main.lisp'],
      ['LIB:other;test.txt.3', '/fallback/other/test.txt'],
    ]) assert.equal(pathnameText(w, call('TRANSLATE-LOGICAL-PATHNAME', text(full))[0]), expected);
    const graph = keep(call('LOGICAL-PATHNAME-TRANSLATIONS', text('lib'))[0]);
    assert.equal(pathnameText(w, h.get(h.get(graph, 0), 0)), 'LIB:SRC;**;*.*.*');
    translations('BUILD', ['**;*.*.*', 'LIB:SRC;**;*.*.*']);
    assert.throws(() => call('TRANSLATE-LOGICAL-PATHNAME', path('LIB:SRC;X.LISP.1')), /circular/);
    const p = keep(call('MAKE-PATHNAME', w.keyword('DIRECTORY'), keep(list(h, [w.keyword('ABSOLUTE'), text('TEMP')])),
      w.keyword('NAME'), text('REPORT'), w.keyword('TYPE'), text('TXT'), w.keyword('CASE'), w.keyword('COMMON'))[0]);
    assert.equal(pathnameText(w, p), '/temp/report.txt');
    assert.equal(h.text(call('PATHNAME-NAME', p, w.keyword('CASE'), w.keyword('COMMON'))[0]), 'REPORT');
    assert.deepEqual(call('PATHNAME', p), [p]);
    assert.deepEqual(call('PATHNAMEP', p), [w.t]);
  });
  m.close();
});
