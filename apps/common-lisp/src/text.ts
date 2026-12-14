import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl } from '@go-go-golems/ctk-mid';
import { CHARACTER, NIL, STRING, TRUE } from './atoms.ts';
import { reserve } from './cons.ts';
import type { TextOperation } from './text-forms.ts';
import { comparison } from './text-forms.ts';

export function emitText(b: AnyBuilder, op: TextOperation, args: V[], ctx: V, heap: number | undefined,
                         image: { table: number; start: number }): V {
  const c = new MidControl(b);
  const i = (n: number) => b['i32.const'](n), w = (n: bigint) => b['i64.const'](n);
  const truth = (test: V) => b.select(w(TRUE), w(NIL), test);
  const tagged = (x: V, tag: bigint, mask = 15n) => b['i64.eq'](b['i64.and'](x, w(mask)), w(tag));
  const add = (x: V, n: number) => b['i32.add'](x, i(n));
  const and = (a: V, d: V) => b['i32.and'](a, d), or = (a: V, d: V) => b['i32.or'](a, d);
  const narrow = (x: V, bits: number) => b['i32.wrap_i64'](b['i64.shr_u'](x, w(BigInt(bits))));
  const integer = (x: V) => b['i64.shl'](b['i64.extend_i32_u'](x), w(1n));
  const character = (x: V) => b['i64.or'](b['i64.shl'](b['i64.extend_i32_u'](x), w(4n)), w(CHARACTER));
  const between = (x: V, lo: number, hi: number) => b['i32.le_u'](add(x, -lo), i(hi - lo));
  const lower = (x: V) => between(x, 97, 122);
  const upper = (x: V) => between(x, 65, 90);
  const alpha = (x: V) => or(upper(x), lower(x));
  const alnum = (x: V) => or(alpha(x), between(x, 48, 57));
  const upcase = (x: V) => b.select(add(x, -32), x, lower(x));
  const downcase = (x: V) => b.select(add(x, 32), x, upper(x));
  const code = (x: V, fold = false) => fold ? upcase(narrow(x, 4)) : narrow(x, 4);
  function require(test: V) {
    const ok = c.label('valid'), bad = c.label('invalid');
    c.branch(test, ok, bad);
    c.bind(bad);
    b.unreachable();
    c.bind(ok);
  }

  const [x, y, z] = args;
  const compare = comparison(op);
  if (compare && op.startsWith('CHAR')) {
    // /= and CHAR-NOT-EQUAL require every pair to differ. The remaining
    // relations compare adjacent values after evaluating every operand.
    const points = args.map(a => code(a, compare.fold));
    let result = i(1);
    for (let n = 1; n < points.length; n++) {
      for (let j = compare.relation === 'ne' ? 0 : n - 1; j < n; j++)
        result = and(result, b['i32.' + compare.relation](points[j], points[n]));
    }
    return truth(result);
  }
  switch (op) {
    case 'CHARACTERP': return truth(tagged(x, CHARACTER));
    case 'STRINGP': case 'SIMPLE-STRING-P': return truth(tagged(x, STRING));
    case 'CHAR-CODE': case 'CHAR-INT': return integer(code(x));
    case 'CODE-CHAR': {
      const point = narrow(x, 1);
      const valid = and(b['i64.le_u'](x, w(0x10ffffn << 1n)), b['i32.eqz'](between(point, 0xd800, 0xdfff)));
      return b.select(character(point), w(NIL), valid);
    }
    case 'CHAR-UPCASE': return character(upcase(code(x)));
    case 'CHAR-DOWNCASE': return character(downcase(code(x)));
    case 'LOWER-CASE-P': return truth(lower(code(x)));
    case 'UPPER-CASE-P': return truth(upper(code(x)));
    case 'BOTH-CASE-P': case 'ALPHA-CHAR-P': return truth(alpha(code(x)));
    case 'ALPHANUMERICP': return truth(alnum(code(x)));
    case 'GRAPHIC-CHAR-P': return truth(between(code(x), 32, 126));
    case 'STANDARD-CHAR-P': return truth(or(between(code(x), 32, 126), b['i32.eq'](code(x), i(10))));
    case 'DIGIT-CHAR-P': {
      const u = code(x, true);
      const digit = b.select(add(u, -48), add(u, -55), between(u, 48, 57));
      return b.select(integer(digit), w(NIL), and(alnum(u), b['i32.lt_u'](digit, narrow(y, 1))));
    }
    case 'DIGIT-CHAR': {
      const d = narrow(x, 1);
      const point = b.select(add(d, 48), add(d, 55), b['i32.lt_u'](d, i(10)));
      return b.select(character(point), w(NIL), b['i64.lt_u'](x, y));
    }
  }

  // The header contains the tagged length. One i64 per character keeps
  // indexing independent of the encoded byte count of the source spelling.
  const header = { offset: 0, align: 3 }, payload = { offset: 8, align: 3 };
  const address = (s: V) => add(b['i32.wrap_i64'](s), -Number(STRING));
  const length = (p: V) => b['i64.load'](p, header);
  const slot = (p: V, index: V) => b['i32.add'](p, b['i32.shl'](index, i(3)));
  const at = (p: V, index: V) => b['i64.load'](slot(p, index), payload);
  const ref = (p: V) => b['i64.or'](b['i64.extend_i32_u'](p), w(STRING));
  function allocate(n: V) {
    // Round (n+1) words to an even number. The aligned size must fit i32.
    require(b['i64.le_u'](n, w(0x1ffffffdn << 1n)));
    const bytes = b['i32.and'](b['i32.shl'](add(narrow(n, 1), 2), i(3)), i(-16));
    const base = reserve(b, ctx, heap!, bytes);
    b['i64.store'](base, n, header);
    return base;
  }
  function range(p: V, first = w(0n), last = w(NIL)): [V, V] {
    const end = b.select(length(p), last, b['i64.eq'](last, w(NIL)));
    require(and(b['i64.le_u'](first, end), b['i64.le_u'](end, length(p))));
    return [narrow(first, 1), narrow(end, 1)];
  }

  if (op === 'STRING' || op === 'SYMBOL-NAME') {
    const done = c.label('designator', ['i64']);
    if (op === 'STRING') {
      c.branchOut(tagged(x, STRING), done, x);
      const single = c.label('character'), symbol = c.label('symbol');
      c.branch(tagged(x, CHARACTER), single, symbol);
      c.bind(single);
      const p = allocate(w(2n));
      b['i64.store'](p, x, payload);
      c.goto(done, ref(p));
      c.bind(symbol);
    }
    require(tagged(x, 1n, 3n));
    c.goto(done, b['i64.load'](slot(i(image.table), narrow(x, 2)), header));
    return c.bind(done)[0];
  }

  const p = address(x);
  if (op === 'TEXT-LENGTH') return length(p);
  if (op === 'CHAR' || op === 'SET-CHAR') {
    require(tagged(x, STRING));
    require(b['i64.lt_u'](y, length(p)));
    const index = narrow(y, 1);
    if (op === 'CHAR') return at(p, index);
    require(and(b['i32.ge_u'](p, i(image.start)), tagged(z, CHARACTER)));
    b['i64.store'](slot(p, index), z, payload);
    return z;
  }
  if (compare || op === 'EQUAL' || op === 'EQUALP') {
    const done = c.label('relation', ['i64']);
    const fold = compare?.fold ?? (op === 'EQUALP');
    const rel = compare?.relation ?? 'eq';
    if (!compare) {
      if (fold) c.branchOut(and(tagged(x, CHARACTER), tagged(y, CHARACTER)), done,
        truth(b['i32.eq'](code(x, true), code(y, true))));
      c.branchOut(b['i32.eqz'](and(tagged(x, STRING), tagged(y, STRING))), done, w(NIL));
    }
    const q = address(y);
    const [a, end] = range(p, args[2], args[3]), [d, limit] = range(q, args[4], args[5]);
    const loop = c.label('compare', ['i32', 'i32']), prefix = c.label('prefix'), mismatch = c.label('mismatch');
    c.goto(loop, a, d);
    const [j, k] = c.bind(loop);
    const finish = (left: V, right: V) => b.select(rel === 'eq' ? w(TRUE) : integer(j),
      w(NIL), b['i32.' + rel](left, right));
    const left = b['i32.sub'](end, j), right = b['i32.sub'](limit, k);
    c.branch(or(b['i32.eqz'](left), b['i32.eqz'](right)), prefix, mismatch);
    c.bind(prefix);
    c.goto(done, finish(left, right));
    c.bind(mismatch);
    const u = code(at(p, j), fold), v = code(at(q, k), fold);
    c.branchOut(b['i32.eq'](u, v), loop, add(j, 1), add(k, 1));
    c.goto(done, finish(u, v));
    return c.bind(done)[0];
  }

  const make = op === 'MAKE-STRING', slice = op === 'SUBSEQ';
  if (!make) require(tagged(x, STRING));
  const [start, end] = make ? [i(0), narrow(x, 1)] : range(p, y, z);
  const size = make ? x : slice ? integer(b['i32.sub'](end, start)) : length(p);
  const dest = allocate(size), n = narrow(size, 1);
  const loop = c.label('copy', ['i32', 'i32']), done = c.label('copied');
  c.goto(loop, i(0), i(0));
  const [j, inWord] = c.bind(loop);
  c.branchOut(b['i32.eq'](j, n), done);
  let next = inWord, value: V;
  if (make) value = b.select(w(CHARACTER), y, b['i64.eq'](y, w(NIL)));
  else {
    const index = slice ? b['i32.add'](j, start) : op === 'REVERSE-TEXT' ? add(b['i32.sub'](n, j), -1) : j;
    value = at(p, index);
    if (op.startsWith('STRING-')) {
      const inside = and(b['i32.ge_u'](j, start), b['i32.lt_u'](j, end));
      const point = code(value);
      const changed = op === 'STRING-CAPITALIZE' ? b.select(downcase(point), upcase(point), inWord)
        : op === 'STRING-UPCASE' ? upcase(point) : downcase(point);
      next = and(inside, alnum(point));
      value = b.select(character(changed), value, inside);
    }
  }
  b['i64.store'](slot(dest, j), value, payload);
  c.goto(loop, add(j, 1), next);
  c.bind(done);
  return ref(dest);
}
