import assert from 'node:assert/strict';
import test from 'node:test';
import { equal } from '../src/world/equality.ts';
import { hashCode } from '../src/world/hashing.ts';
import { Heap } from '../src/world/heap.ts';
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
    for (const value of [pair, b]) builder.add({ bindings: [], lambdas: [{
      params: { required: [], optional: [], aux: [], allowOtherKeys: false }, captures: [],
      body: { tag: 'literal', value, context: 'all', span: { file: 'paths.lisp', start: 0, end: 1 } },
    }] });
    const target = new World(new Heap({ stress: true, verify: true })), th = target.heap;
    builder.finish().instantiate(target, core => {
      const body = core.lambdas[0].body;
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
