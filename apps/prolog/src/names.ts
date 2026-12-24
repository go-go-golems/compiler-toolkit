// The names of a program in memory: a row for each atom and each functor, and the characters of the atoms. Both tables grow
// while the program runs. A name has one row, so two atoms are the same exactly if their cells are.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { ATOM, FUN, INT } from './cells.ts';
import type { Symbols } from './cells.ts';
import { split } from './link.ts';
import { library } from './machine.ts';
import type { areas, Emit, Runtime } from './machine.ts';

type Areas = ReturnType<typeof areas>;
/**
 * A row of the symbol table. Row n belongs to symbol n: the table slot of the function that runs a goal with this name and
 * number of arguments, the cell of the name, and the row with the same name and another number of arguments above zero.
 * The chain of a name begins in the row of the atom. The last word is the functor's cell, or the address of the atom's text.
 */
export const SYM = { slot: 0, name: 4, next: 8, cell: 12, size: 16 };
/** The text of an atom: the next one in the same bucket, the atom's cell, the number of characters, and a word for each of them. */
export const TEXT = { next: 0, cell: 4, length: 8, chars: 12 };
/** Bytes that no new name can take, so that a name of the program is still found when there is no room for new ones. */
const SPARE = 4096;

export interface Names {
  /** (atom) -> the address of its text */
  text: number;
  /** (atom, atom) -> -1, 0 or 1: the order of their characters */
  order: number;
  /** (atom, number of arguments above 0) -> the functor; or 0 if there is no room for a new row, and the error is thrown */
  symbol: number;
  /** (address of a text) -> the address of its bucket */
  hash: number;
  /** () -> 0: put the names of the program into the buckets */
  index: number;
  /** () -> the atom with the characters of the free text; or 0 if there is no room for a new one, and the error is thrown */
  atom: number;
  /** () -> 1: the free text is empty */
  begin: number;
  /** (code point) -> 1: it is the next character of the free text; or 2 if there is no room, and the error is thrown */
  add: number;

  /** What follows are goals of the library. (T, I) -> the character number I of an atom, as an atom of one character; or 0 */
  char: number;
  /** the same as an integer */
  code: number;
  /** (atom) -> the number of its characters */
  length: number;
  /** (term) -> 1: it is an atom of one character, which is now the next one of the free text. 0: it is not. Or 2 */
  put: number;
  /** the same for an integer that is a code point */
  put_code: number;
  /** (atom, from, to) -> 1: these characters are the next ones of the free text; or 2 */
  put_atom: number;
  /** (S, atom, I) -> 1 if the characters of the atom from number I on are those of the atom S, or else 0. There are enough of them */
  found: number;
}

export function names(p: ProgramBuilder, rt: Runtime, at: Areas, symbols: Symbols, out: { readonly full: number }, none: () => number): Names {
  const { f, define } = library<Names>(p, rt, {
    text: ['$text_of', 1], order: ['$text_order', 2], symbol: ['$symbol', 2], hash: ['$hash', 1], index: ['$index', 0], atom: ['$atom', 0], begin: ['$begin', 0], add: ['$add_char', 1],
    char: ['$char', 2], code: ['$code', 2], length: ['$length', 1], put: ['$put', 1], put_code: ['$put_code', 1], put_atom: ['$put_atom', 3], found: ['$found', 3],
  });
  const integer = (c: Emit, n: V) => c.b['i32.or'](c.b['i32.shl'](n, c.i(4)), c.i(INT)), number = (c: Emit, x: V) => c.b['i32.shr_s'](c.deref(x), c.i(4));
  const rowOf = (c: Emit, atom: V) => c.add(c.b['i32.and'](atom, c.i(-16)), at.symbols), next = (c: Emit, text: V) => c.add(c.add(text, TEXT.chars), c.b['i32.shl'](c.load(text, TEXT.length), c.i(2)));
  /** Without room the error is thrown, and the function returns `result`. */
  const thrown = (c: Emit, result: number) => { const full = c.cold(() => c.label('full')); return { full, close: () => { c.bind(full); c.call(out.full); c.ret(c.i(result)); } }; };
  /** Take a row. */
  const take = (c: Emit, full: ReturnType<Emit['label']>) => { const r = c.word(at.nextRow); c.branchOut(c.b['i32.gt_u'](c.add(r, SYM.size), c.i(at.texts)), full); c.setWord(at.nextRow, c.add(r, SYM.size)); return r; };

  define('text', (c, atom) => c.ret(c.load(rowOf(c, atom), SYM.cell)));
  define('order', (c, x, y) => {
    const { b } = c, s = c.call(f.text, x), t = c.call(f.text, y), n = c.load(s, TEXT.length), m = c.load(t, TEXT.length);
    const least = b.select(n, m, b['i32.lt_u'](n, m)), other = c.label('other', ['i32', 'i32']);
    c.loop('character', [c.i(0)], ([i], out) => {
      c.branchOut(b['i32.ge_u'](i, least), out);
      const o = b['i32.shl'](i, c.i(2)), u = c.load(c.add(s, o), TEXT.chars), v = c.load(c.add(t, o), TEXT.chars);
      c.branchOut(b['i32.ne'](u, v), other, u, v);
      return [c.add(i, 1)];
    });
    c.goto(other, n, m);                                  // the shorter one is the beginning of the other
    const [u, v] = c.bind(other);
    c.ret(b['i32.sub'](b['i32.gt_u'](u, v), b['i32.lt_u'](u, v)));
  });

  define('symbol', (c, name, n) => {
    const { b } = c, first = rowOf(c, name), found = c.label('found', ['i32']), { full, close } = thrown(c, 0);
    c.loop('row', [c.load(first, SYM.next)], ([r], out) => {
      c.need(r, out);
      const cell = c.load(r, SYM.cell);
      c.branchOut(c.eq(b['i32.and'](b['i32.shr_u'](cell, c.i(4)), c.i(255)), n), found, cell);
      return [c.load(r, SYM.next)];
    });
    const r = take(c, full), cell = b['i32.or'](b['i32.shl'](b['i32.or'](b['i32.shl'](c.add(r, -at.symbols), c.i(4)), n), c.i(4)), c.i(FUN));      // the row number is (r - at.symbols) / 16
    c.store(r, c.i(none()), SYM.slot); c.store(r, name, SYM.name); c.store(r, c.load(first, SYM.next), SYM.next); c.store(r, cell, SYM.cell);
    c.store(first, r, SYM.next);
    c.goto(found, cell);
    c.ret(c.bind(found)[0]);
    close();
  });

  define('hash', (c, text) => {
    const { b } = c, end = next(c, text);
    const [, h] = c.loop('character', [c.add(text, TEXT.chars), c.i(0x811c9dc5)], ([a, h], out) => { c.branchOut(c.eq(a, end), out); return [c.add(a, 4), b['i32.mul'](b['i32.xor'](h, c.load(a)), c.i(0x01000193))]; });
    c.ret(c.add(b['i32.and'](b['i32.xor'](h, b['i32.shr_u'](h, c.i(15))), c.i(at.records - at.texts - 4)), at.texts));
  });
  define('index', c => {
    const end = c.word(at.nextText);
    c.loop('text', [c.i(at.records)], ([t], out) => {
      c.branchOut(c.eq(t, end), out);
      const bucket = c.call(f.hash, t);
      c.store(t, c.load(bucket), TEXT.next);
      c.store(bucket, t);
      return [next(c, t)];
    });
    c.setWord(at.indexed, c.i(1));
    c.ret(c.i(0));
  });

  // The free text stands where the next new one will be. If its characters are already a name, it is used again.
  define('begin', c => { c.store(c.word(at.nextText), c.i(0), TEXT.length); c.ret(c.i(1)); });
  define('add', (c, x) => {
    const text = c.word(at.nextText), n = c.load(text, TEXT.length), a = next(c, text), { full, close } = thrown(c, 2);
    c.branchOut(c.b['i32.gt_u'](a, c.i(at.heap - 4 - TEXT.chars)), full);                    // and the next free text has room for its length
    c.store(a, x);
    c.store(text, c.add(n, 1), TEXT.length);
    c.ret(c.i(1));
    close();
  });
  define('atom', c => {
    const { b } = c, have = c.label('have'), first = c.label('first'), { full, close } = thrown(c, 0);
    c.branch(c.word(at.indexed), have, first);
    c.bind(first); c.call(f.index); c.goto(have);
    c.bind(have);
    const text = c.word(at.nextText), end = next(c, text), size = b['i32.sub'](end, text), bucket = c.call(f.hash, text), found = c.label('found', ['i32']);
    c.loop('candidate', [c.load(bucket)], ([t], out) => {
      c.need(t, out);
      const other = c.label('other');
      c.loop('word', [c.i(TEXT.length)], ([o], same) => { c.branchOut(c.eq(o, size), same); c.need(c.eq(c.load(c.add(t, o)), c.load(c.add(text, o))), other); return [c.add(o, 4)]; });
      c.goto(found, c.load(t, TEXT.cell));
      c.bind(other);
      return [c.load(t, TEXT.next)];
    });
    c.branchOut(b['i32.gt_u'](end, c.i(at.heap - SPARE)), full);
    const r = take(c, full), cell = b['i32.or'](c.add(r, -at.symbols), c.i(ATOM));
    c.store(r, c.i(none()), SYM.slot); c.store(r, cell, SYM.name); c.store(r, c.i(0), SYM.next); c.store(r, text, SYM.cell);
    c.store(text, c.load(bucket), TEXT.next); c.store(text, cell, TEXT.cell);
    c.store(bucket, text);
    c.setWord(at.nextText, end);
    c.goto(found, cell);
    c.ret(c.bind(found)[0]);
    close();
  });

  // What the library's clauses pass is known, but it can be a reference to an atom or an integer.
  const textOf = (c: Emit, x: V) => c.call(f.text, c.deref(x)), charAt = (c: Emit, atom: V, i: V) => c.load(c.add(textOf(c, atom), c.b['i32.shl'](number(c, i), c.i(2))), TEXT.chars);
  define('char', (c, atom, i) => {
    const no = c.label('no');
    c.call(f.begin);
    c.need(c.eq(c.call(f.add, charAt(c, atom, i)), 1), no);
    c.ret(c.call(f.atom));
    c.bind(no); c.ret(c.i(0));
  });
  define('code', (c, atom, i) => c.ret(integer(c, charAt(c, atom, i))));
  define('length', (c, atom) => c.ret(integer(c, c.load(textOf(c, atom), TEXT.length))));
  define('put', (c, x0) => {
    const no = c.label('no'), x = c.deref(x0);
    c.need(c.eq(c.b['i32.and'](x, c.i(15)), ATOM), no);
    const text = c.call(f.text, x);
    c.need(c.eq(c.load(text, TEXT.length), 1), no);
    c.ret(c.call(f.add, c.load(text, TEXT.chars)));
    c.bind(no); c.ret(c.i(0));
  });
  define('put_code', (c, x0) => {
    const no = c.label('no'), x = c.deref(x0), n = c.b['i32.shr_s'](x, c.i(4));
    c.need(c.eq(c.b['i32.and'](x, c.i(15)), INT), no);
    c.need(c.b['i32.le_u'](n, c.i(0x10ffff)), no);
    c.ret(c.call(f.add, n));
    c.bind(no); c.ret(c.i(0));
  });
  define('put_atom', (c, atom, from, to) => {
    const full = c.label('thrown'), end = number(c, to), text = c.add(textOf(c, atom), TEXT.chars);
    c.loop('character', [number(c, from)], ([i], out) => {
      c.branchOut(c.b['i32.ge_s'](i, end), out);
      c.need(c.eq(c.call(f.add, c.load(c.add(text, c.b['i32.shl'](i, c.i(2))))), 1), full);
      return [c.add(i, 1)];
    });
    c.ret(c.i(1));
    c.bind(full); c.ret(c.i(2));
  });
  define('found', (c, part, atom, i) => {
    const text = textOf(c, part), end = next(c, text), by = c.b['i32.sub'](c.add(textOf(c, atom), c.b['i32.shl'](number(c, i), c.i(2))), text), no = c.label('no');
    c.loop('character', [c.add(text, TEXT.chars)], ([a], out) => { c.branchOut(c.eq(a, end), out); c.need(c.eq(c.load(a), c.load(c.add(a, by))), no); return [c.add(a, 4)]; });
    c.ret(c.i(1));
    c.bind(no); c.ret(c.i(0));
  });
  return f;
}

/**
 * The tables as they stand in memory when the run begins. `slots` has the predicates that a goal can reach, and `$none/1` for all
 * others. `texts`: are the characters of the atoms needed, too?
 */
export function tables(symbols: Symbols, slots: ReadonlyMap<string, number>, at: Areas, texts: boolean): { at: number; bytes: Uint8Array }[] {
  const { names } = symbols, row = (n: number) => at.symbols + SYM.size * n;
  for (const key of slots.keys()) { const { name, arity } = split(key); symbols.intern(name, arity); }
  for (const { name } of names) symbols.intern(name);     // the list grows while it is read: a name without a row gets one
  if (row(names.length) > at.texts) throw Error(`the program has ${names.length} names: more than symbolBytes has room for`);
  const words = new Int32Array(names.length * SYM.size / 4), last = new Map<string, number>(), none = slots.get('$none/1') ?? 0, chars: number[] = [];
  names.forEach(({ name, arity }, n) => {
    const atom = symbols.atom(name);
    words.set([slots.get(`${name}/${arity}`) ?? none, atom, 0, arity ? symbols.functor(name, arity) : texts ? at.records + 4 * chars.length : atom], 4 * n);
    if (!arity && texts) { const codes = [...name].map(c => c.codePointAt(0)!); chars.push(0, atom, codes.length); for (const x of codes) chars.push(x); }
  });
  names.forEach(({ name, arity }, n) => {
    if (!arity) return;
    words[4 * (last.get(name) ?? symbols.intern(name)) + SYM.next / 4] = row(n);
    last.set(name, n);
  });
  const nextText = at.records + 4 * chars.length;
  if (texts && nextText > at.heap - SPARE) throw Error('the names of the program are longer than textBytes has room for');
  const bytes = (xs: ArrayLike<number>) => new Uint8Array(new Int32Array(xs).buffer);
  return [{ at: at.nextRow, bytes: bytes([row(names.length), nextText]) }, { at: at.symbols, bytes: bytes(words) }, ...texts ? [{ at: at.records, bytes: bytes(chars) }] : []];
}
