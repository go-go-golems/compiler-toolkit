import { typeFault } from './faults.ts';
import { selector } from '../lists.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import type { Machine } from './machine.ts';
import { standardNames } from './names.ts';
import { modifyExpansion } from './places.ts';
import type { Registration } from './primitives.ts';
import { eql, indexFault, list, spine, unpack, vector } from './primitives.ts';
import { Syntax } from './syntax.ts';
import type { World } from './world.ts';

/** Ordinary SETF functions take the new value first, including when called
 * as functions from APPLY. Composite locations stay in the expander. */
export function installPlaces(world: World, machine: Machine, r: Registration) {
  const { heap: h, nil } = world;
  const { one } = r;
  one('CTK:MODIFY-EXPANSION', 3, ([packet, fn, forms]) =>
    h.scope(keep => modifyExpansion(new Syntax(world, keep), packet, fn, forms)));
  one('SETF:SYMBOL-VALUE', 2, ([value, sym]) => { machine.assign(sym, value); return value; });
  for (const name of standardNames) {
    const path = selector(name);
    if (!path) continue;
    one('SETF:' + name, 2, ([value, cell]) => {
      for (let i = 0; i < path.length; i++) {
        if (h.kind(cell) !== 'pair') typeFault(world, cell, 'CONS', 'expected a cons');
        const field = path[i] === 'A' ? 0 : 1;
        if (i === path.length - 1) h.set(cell, field, value);
        else cell = h.get(cell, field);
      }
      return value;
    });
  }
  one('SETF:NTH', 3, ([value, n, xs]) => {
    const [cell] = machine.call(world.cl('NTHCDR'), [n, xs]);
    if (h.kind(cell) !== 'pair') typeFault(world, cell, 'CONS', 'expected a cons');
    h.set(cell, 0, value);
    return value;
  });

  function cells(x: Word) {
    const { cells, tail } = spine(h, x);
    if (tail !== nil) typeFault(world, tail, 'LIST', 'expected a proper list');
    return cells;
  }
  one('ROW-MAJOR-AREF', 2, ([x, n]) => {
    if (!vector(h.kind(x))) throw Error('expected a vector');
    return h.get(x, Number(h.integerValue(n)));
  });
  for (const name of ['AREF', 'ROW-MAJOR-AREF', 'SVREF', 'BIT', 'SBIT', 'ELT', 'CHAR', 'SCHAR']) {
    one('SETF:' + name, 3, ([value, x, index]) => {
      if (!world.types.matches(index, world.cl('INTEGER'))) typeFault(world, index, 'INTEGER', 'expected an integer');
      const kind = h.kind(x), i = Number(h.integerValue(index));
      if (name === 'ELT' && !vector(kind)) {
        const cell = cells(x)[i];
        if (cell === undefined) indexFault(world, index, cells(x).length);
        h.set(cell, 0, value);
      } else {
        if (!vector(kind)) throw Error('expected a vector');
        if (name === 'SVREF' && kind !== 'vector') throw Error('expected a simple vector');
        if ((name === 'SCHAR' || name === 'CHAR') && kind !== 'string') throw Error('expected a string');
        if ((name === 'BIT' || name === 'SBIT') && kind !== 'bit-vector') throw Error('expected a bit vector');
        if (i < 0 || i >= h.length(x)) indexFault(world, index, h.length(x));
        h.set(x, i, value);
      }
      return value;
    });
  }
  one('SETF:SUBSEQ', [3, 4], ([source, target, start, end = nil]) => {
    const dst = vector(h.kind(target)) ? undefined : cells(target);
    const src = vector(h.kind(source)) ? undefined : cells(source);
    const length = dst?.length ?? h.length(target);
    const i = Number(h.integerValue(start)), limit = end === nil ? length : Number(h.integerValue(end));
    if (i < 0 || i > limit || limit > length) throw Error('invalid subsequence bounds');
    const n = Math.min(limit - i, src?.length ?? h.length(source));
    // Source and target can be the same vector or share list tails.
    const values = Array.from({ length: n }, (_, j) => src ? h.get(src[j], 0) : h.get(source, j));
    values.forEach((value, j) => h.set(dst ? dst[i + j] : target, dst ? 0 : i + j, value));
    return source;
  });
  const key = world.keyword('KEY'), test = world.keyword('TEST'), testNot = world.keyword('TEST-NOT');
  one('ADJOIN', [2], args => h.scope(keep => {
    const [item, xs] = args, options = parseKeywords(world, args, 2, [key, test, testNot]);
    const project = options.get(key) ?? nil, predicate = options.get(test) ?? options.get(testNot);
    if (options.has(test) && options.has(testNot)) throw Error('conflicting tests in ADJOIN');
    const apply = (x: Word) => project === nil ? x : machine.call(project, [x])[0] ?? nil;
    const sought = keep(apply(item));
    for (const entry of unpack(world, xs)) {
      const value = apply(entry);
      const equal = predicate === undefined ? eql(h, sought, value) :
        (machine.call(predicate, [sought, value])[0] ?? nil) !== nil;
      if (equal !== options.has(testNot)) return xs;
    }
    return h.cons(item, xs);
  }));
  properties(world, r);
  bytes(world, r);
}

function properties(world: World, { one, define }: Registration) {
  const { heap: h, nil, t } = world;
  const plist = (x: Word) => {
    const cell = world.symbol(x).plist;
    return cell.bound ? cell.get() : nil;
  };
  function lookup(xs: Word, accepts: (key: Word) => boolean) {
    const { cells, tail } = spine(h, xs);
    if (tail !== nil || cells.length % 2) typeFault(world, tail, 'LIST', 'expected a property list');
    for (let i = 0; i < cells.length; i += 2) {
      const key = h.get(cells[i], 0);
      if (accepts(key)) return { key, rest: cells[i], slot: cells[i + 1], previous: cells[i - 1] };
    }
  }
  function put(xs: Word, key: Word, value: Word) {
    const match = lookup(xs, k => k === key);
    if (!match) return list(h, [key, value], xs);
    h.set(match.slot, 0, value);
    return xs;
  }
  function remove(xs: Word, key: Word) {
    const match = lookup(xs, k => k === key);
    if (!match) return [xs, nil];
    const tail = h.get(match.slot, 1);
    if (match.previous === undefined) return [tail, t];
    h.set(match.previous, 1, tail);
    return [xs, t];
  }
  one('SYMBOL-PLIST', 1, ([x]) => plist(x));
  one('SETF:SYMBOL-PLIST', 2, ([value, x]) => { world.symbol(x).plist.set(value); return value; });
  for (const name of ['GET', 'GETF']) one(name, [2, 3], ([x, key, fallback = nil]) => {
    const match = lookup(name === 'GET' ? plist(x) : x, k => k === key);
    return match ? h.get(match.slot, 0) : fallback;
  });
  define('GET-PROPERTIES', 2, ([xs, indicators]) => {
    const keys = new Set(unpack(world, indicators));
    const match = lookup(xs, k => keys.has(k));
    return match ? [match.key, h.get(match.slot, 0), match.rest] : [nil, nil, nil];
  });
  one('CTK:PUTF', 3, ([xs, key, value]) => put(xs, key, value));
  one('SETF:GET', [3, 4], ([value, x, key]) => {
    world.symbol(x).plist.set(put(plist(x), key, value));
    return value;
  });
  define('CTK:REMF', 2, ([xs, key]) => remove(xs, key));
  one('REMPROP', 2, ([x, key]) => {
    const [xs, removed] = remove(plist(x), key);
    if (removed !== nil) world.symbol(x).plist.set(xs);
    return removed;
  });
}

function bytes(world: World, { one, test }: Registration) {
  const { heap: h } = world, tag = world.cl('BYTE');
  one('BYTE', 2, ([size, position]) => {
    if (h.integerValue(size) < 0n || h.integerValue(position) < 0n) throw Error('negative byte size or position');
    return h.allocate('record', [tag, size, position]);
  });
  function field(spec: Word, i: number) {
    if (h.kind(spec) !== 'record' || h.length(spec) !== 3 || h.get(spec, 0) !== tag)
      throw Error('expected a byte specifier');
    return h.get(spec, i);
  }
  one('BYTE-SIZE', 1, ([spec]) => field(spec, 1));
  one('BYTE-POSITION', 1, ([spec]) => field(spec, 2));
  function bits(spec: Word) {
    const size = h.integerValue(field(spec, 1)), pos = h.integerValue(field(spec, 2));
    return { mask: (1n << size) - 1n, pos };
  }
  function extract(spec: Word, x: Word, aligned: boolean) {
    const { mask, pos } = bits(spec);
    const byte = (h.integerValue(x) >> pos) & mask;
    return aligned ? byte << pos : byte;
  }
  test('LDB-TEST', 2, ([spec, x]) => extract(spec, x, false) !== 0n);
  for (const name of ['LDB', 'MASK-FIELD'])
    one(name, 2, ([spec, x]) => h.integer(extract(spec, x, name === 'MASK-FIELD')));
  for (const name of ['DPB', 'DEPOSIT-FIELD']) one(name, 3, ([value, spec, target]) => {
    const { mask, pos } = bits(spec), region = mask << pos;
    const source = name === 'DPB' ? h.integerValue(value) << pos : h.integerValue(value);
    return h.integer((h.integerValue(target) & ~region) | (source & region));
  });
}
