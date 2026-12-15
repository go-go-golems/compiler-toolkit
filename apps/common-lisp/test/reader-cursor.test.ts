import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap } from '../src/world/heap.ts';
import { World } from '../src/world/world.ts';
import { Reader, reader } from '../src/world/reader.ts';
import { pathnameText } from '../src/world/pathnames.ts';

test('a complete list does not consult the next stream chunk and positions count UTF-16 units', () => {
  const w = new World();
  const available = Array.from('(😀 #16rff #P"a/b.lisp" |a\\|b|)');
  let ended = false, consumed = 0;
  function peek() {
    if (!available.length && !ended) throw Error('premature request for another chunk');
    return available[0];
  }
  const input = new Reader(w, {
    peek, take() { const c = peek(); available.shift(); consumed += c?.length ?? 0; return c; },
  }, 'chunk.lisp');
  const result = input.read()!;
  assert.equal(input.offset, consumed);
  assert.equal(result.end, consumed);
  assert.deepEqual(result.children.slice(0, 2).map(x => [x.start, x.end]), [[1, 3], [4, 10]]);
  assert.equal(w.heap.integerValue(result.children[1].value), 255n);
  assert.equal(pathnameText(w, result.children[2].value), 'a/b.lisp');
  assert.equal(w.symbol(result.children[3].value).name, 'a|b');
  available.push(...' #| first #| second |# end |# x');
  ended = true;
  assert.equal(input.read()!.value, w.intern('X'));
  assert.equal(input.read(), undefined);
});

test('copied classes include escapes, string delimiters, whitespace and independent dispatch definitions', () => {
  const w = new World(), rt = w.readtable.copy();
  rt.syntaxFrom('!', '"', w.readtable).syntaxFrom('~', '\\', w.readtable)
    .syntaxFrom('^', '|', w.readtable).syntaxFrom('%', ' ', w.readtable)
    .syntaxFrom('@', '#', w.readtable);
  const copy = rt.copy();
  rt.setDispatch('@', 'X', r => r.world.nil);
  const input = reader(w, '(!a~!b!%foo~:bar%^mixed Case^%@x1F #x20)').using(copy);
  const [str, escaped, mixed, hex, original] = input.read()!.children;
  assert.equal(w.heap.text(str.value), 'a!b');
  assert.equal(w.symbol(escaped.value).name, 'FOO:BAR');
  assert.equal(w.symbol(mixed.value).name, 'mixed Case');
  assert.deepEqual([hex.value, original.value], [w.heap.integer(31n), w.heap.integer(32n)]);
  input.close();
});

test('suppression skips semantic failures, disabled eval, skipped graphs and repeated arrays', () => {
  const h = new Heap({ verify: true, stress: true }), w = new World(h);
  const input = reader(w, '(#+absent #999rbad #+absent #.(forbidden 1) #+absent #3P42 ' +
    '#+absent #1=(#1#) #+absent #S(missing:type) #+absent #2A(1) #+absent ... #1=9 #1#)');
  assert.deepEqual(input.read()!.children.map(x => x.value), [h.integer(9n), h.integer(9n)]);
  assert.equal(w.current.find('FORBIDDEN'), undefined);
  input.close();
  assert.equal(h.collect().objects, 0);
});

test('each standard character can acquire escape, whitespace and quote syntax without sharing edits', () => {
  // Standard characters are newline plus the graphic ASCII interval, including space.
  const standard = ['\n', ...Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCodePoint(0x20 + i))];
  const w = new World(), rt = w.readtable;
  for (const c of standard) {
    const other = c === 'x' ? 'y' : 'x';
    function readAs(from: string, input: string) {
      const stream = reader(w, input).using(rt.copy().syntaxFrom(c, from, rt));
      try { return stream.read()!.value; }
      finally { stream.close(); }
    }
    assert.equal(w.symbol(readAs('\\', c + other)).name, other, c);
    assert.equal(w.symbol(readAs('|', c + other + c)).name, other, c);
    assert.equal(w.symbol(readAs(' ', c + other)).name, other.toUpperCase(), c);
    assert.equal(w.heap.text(readAs('"', c + other + c)), other, c);
  }
  for (const c of '\b\t\n\f\r \x7f') {
    const stream = reader(w, c + 'Z').using(rt.copy().syntaxFrom(c, 'X', rt));
    assert.throws(() => stream.read(), /invalid constituent/);
  }
});
