import { NIL } from '../atoms.ts';
import { index, indexFault, integer, integerValue } from './bounds.ts';
import { fault, typeFault } from './faults.ts';
import { isOctet, storageLengthLimit, type Heap, type Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import { list, unpack } from './list.ts';
import type { Registration } from './primitives.ts';
import type { World } from './world.ts';

// Exclusive limits. Rank also bounds recursive traversal of nested contents
// to the reader's nesting budget. All specializations share one size domain.
export const arrayRankLimit = 256;
export const arrayDimensionLimit = storageLengthLimit;
export const elements = ['T', 'CHARACTER', 'BIT', 'NIL', 'OCTET'] as const;
export type Element = typeof elements[number];
/** OCTET is an internal storage name. The public type is a compound
 * specifier and need not name a symbol in any user package. */
export function elementSpecifier(w: World, element: Element): Word {
  return element === 'OCTET' ? list(w.heap, [w.cl('UNSIGNED-BYTE'), w.heap.integer(8n)]) : w.cl(element);
}

// STRING includes every specialization below CHARACTER. Construction
// chooses CHARACTER even though the empty element type also qualifies.
export const stringElements: readonly Element[] = ['CHARACTER', 'NIL'];
export const isStringElement = (kind: Element) => stringElements.includes(kind);

export type ArrayInfo = {
  dimensions: readonly number[];
  totalSize: number;
  element: Element;
  simple: boolean;
  adjustable: boolean;
  fillPointer?: number;
  displacedTo?: Word;
  offset: number;
};
type Options = {
  initialElement?: Word;
  initialContents?: Word;
  adjustable?: boolean;
  fillPointer?: number;
  displacedTo?: Word;
  offset?: number;
};
type Previous = { word: Word; info: ArrayInfo };

// All fields, including dimensions and flags, are tagged words. A descriptor
// stores the immediate target. A backing vector is never exposed to Lisp.
const TARGET = 0, ELEMENT = 1, FLAGS = 2, OFFSET = 3, FILL = 4, DIMS = 5;
const ADJUSTABLE = 1, DISPLACED = 2;
const number = (x: Word) => Number(x >> 1n);
const fixnum = (n: number) => BigInt(n) << 1n;

export function arrayConstants(w: World) {
  const define = (name: string, n: number) => w.symbol(w.cl(name)).value.defineConstant(fixnum(n));
  define('ARRAY-RANK-LIMIT', arrayRankLimit);
  define('ARRAY-DIMENSION-LIMIT', arrayDimensionLimit);
  define('ARRAY-TOTAL-SIZE-LIMIT', arrayDimensionLimit);
}

export function arrayDimension(w: World, x: Word): number {
  return index(w, x, arrayDimensionLimit);
}

function totalSize(dimensions: readonly number[]) {
  if (dimensions.length >= arrayRankLimit) fault('array rank exceeds implementation limit');
  let size = 1n;
  for (const d of dimensions) {
    if (!Number.isInteger(d) || d < 0 || d >= arrayDimensionLimit) fault('invalid array dimension');
    size *= BigInt(d);
  }
  if (size >= BigInt(arrayDimensionLimit)) fault('array total size exceeds implementation limit');
  return Number(size);
}

// Inspect one consistent descriptor grammar in module slots and image words.
// A missing value denotes any Lisp object incompatible with the current field.
type Storage = { element: Element; totalSize: number };
type ArrayField<T> = 'nil' | number | Storage | { fields: T[] } | undefined;

export function verifyArrayLayouts<T>(roots: Iterable<T>, inspect: (x: T) => ArrayField<T>) {
  const checked = new Map<T, Storage>();
  function dimension(x: T) {
    const n = inspect(x);
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= arrayDimensionLimit)
      throw Error('invalid array descriptor number');
    return n;
  }
  for (const root of roots) {
    const active = new Set<T>();
    const stack: { id: T; shape: Storage; offset: number; displaced: boolean }[] = [];
    let id = root, target: Storage | undefined;
    for (;;) {
      if (active.has(id)) throw Error('circular array displacement');
      if ((target = checked.get(id))) break;
      const value = inspect(id);
      if (value === 'nil' && stack.length) break;
      if (!value || typeof value !== 'object') throw Error('invalid array storage');
      if ('element' in value) { target = value; break; }
      const f = value.fields;
      if (f.length < DIMS || f.length >= DIMS + arrayRankLimit) throw Error('invalid array rank');
      const flags = dimension(f[FLAGS]), offset = dimension(f[OFFSET]);
      const element = elements[dimension(f[ELEMENT])];
      const displaced = !!(flags & DISPLACED);
      if (!element || flags > (ADJUSTABLE | DISPLACED) || (!displaced && offset))
        throw Error('invalid array descriptor');
      const size = totalSize(f.slice(DIMS).map(dimension));
      if (inspect(f[FILL]) !== 'nil' && (f.length !== DIMS + 1 || dimension(f[FILL]) > size))
        throw Error('invalid array fill pointer');
      active.add(id);
      stack.push({ id, shape: { element, totalSize: size }, offset, displaced });
      id = f[TARGET];
    }
    let descriptor = checked.has(id);
    while (stack.length) {
      const { id, shape, offset, displaced } = stack.pop()!;
      if (!target ? displaced || shape.element !== 'NIL' :
          shape.element !== target.element || (displaced
            ? offset + shape.totalSize > target.totalSize
            : descriptor || shape.totalSize !== target.totalSize))
        throw Error('incompatible array storage');
      checked.set(id, shape);
      target = shape;
      descriptor = true;
    }
  }
}

/** Validate the array handles of a restored arena before resuming Lisp. */
export function verifyArrays(heap: Heap, arrays: Iterable<Word>) {
  verifyArrayLayouts(arrays, x => {
    if (x === NIL) return 'nil';
    switch (heap.kind(x)) {
      case 'fixnum': return number(x);
      case 'array': return { fields: Array.from({ length: heap.length(x) }, (_, i) => heap.get(x, i)) };
      case 'string': return { element: 'CHARACTER', totalSize: heap.length(x) };
      case 'bit-vector': return { element: 'BIT', totalSize: heap.length(x) };
      case 'octet-vector': return { element: 'OCTET', totalSize: heap.length(x) };
      case 'vector': return { element: 'T', totalSize: heap.length(x) };
    }
  });
}

/** Inspection requests detached dimensions. A single access only needs the
 * product, so it can skip allocating the shape and stop at the first zero. */
function descriptorSize(h: Heap, x: Word, dimensions?: number[]) {
  const end = h.length(x);
  let size = 1;
  for (let k = DIMS; k < end; k++) {
    const d = number(h.get(x, k));
    if (dimensions) dimensions.push(d);
    else if (d === 0) return 0;
    // A zero can follow a prefix whose product overflowed binary64.
    size = d === 0 ? 0 : size * d;
  }
  return size;
}

/** Detached shape, with an optional borrowed handle to the immediate target. */
export function arrayInfo(h: Heap, x: Word): ArrayInfo | undefined {
  const kind = h.kind(x);
  if (kind === 'vector' || kind === 'string' || kind === 'bit-vector' || kind === 'octet-vector') {
    const n = h.length(x);
    const element = kind === 'vector' ? 'T' : kind === 'string' ? 'CHARACTER' :
      kind === 'octet-vector' ? 'OCTET' : 'BIT';
    return { dimensions: [n], totalSize: n, element, simple: true, adjustable: false, offset: 0 };
  }
  if (kind !== 'array') return;
  const flags = number(h.get(x, FLAGS)), fill = h.get(x, FILL);
  const dimensions: number[] = [];
  const totalSize = descriptorSize(h, x, dimensions);
  return {
    dimensions, totalSize, element: elements[number(h.get(x, ELEMENT))],
    simple: flags === 0 && fill === NIL, adjustable: !!(flags & ADJUSTABLE),
    fillPointer: fill === NIL ? undefined : number(fill),
    displacedTo: flags & DISPLACED ? h.get(x, TARGET) : undefined,
    offset: number(h.get(x, OFFSET)),
  };
}

function requireArray(w: World, x: Word) {
  const info = arrayInfo(w.heap, x);
  if (!info) typeFault(w, x, 'ARRAY', 'expected an array');
  return info;
}

export function checkElement(w: World, element: Element, value: Word): void {
  if (element === 'OCTET') {
    if (!isOctet(value)) typeFault(w, value, elementSpecifier(w, element), 'expected an octet');
    return;
  }
  if (element === 'T' || (element === 'BIT' && (value === 0n || value === 2n))
      || (element === 'CHARACTER' && w.heap.kind(value) === 'character')) return;
  typeFault(w, value, element, element === 'CHARACTER' ? 'expected a character'
    : element === 'BIT' ? 'expected a bit' : 'array of element type NIL has no accessible elements');
}

/** Resolve immediately before access. An intervening callback can replace
 * the backing store of any adjustable owner anywhere along the chain. */
function access(h: Heap, x: Word, i: number, value?: Word): Word {
  while (h.kind(x) === 'array') {
    if (i < 0 || i >= descriptorSize(h, x)) fault('row-major index out of bounds');
    i += number(h.get(x, OFFSET));
    x = h.get(x, TARGET);
    if (x === NIL) fault('array of element type NIL has no accessible elements', 'ERROR');
  }
  if (value === undefined) return h.get(x, i);
  h.set(x, i, value);
  return value;
}

export function rowMajorRef(h: Heap, x: Word, index: number): Word {
  return access(h, x, index);
}

export function rowMajorSet(h: Heap, x: Word, index: number, value: Word): Word {
  return access(h, x, index, value);
}

export function setFillPointer(h: Heap, x: Word, length: number): void {
  const info = arrayInfo(h, x);
  if (info?.fillPointer === undefined) fault('expected a vector with a fill pointer');
  if (!Number.isInteger(length) || length < 0 || length > info.totalSize) fault('invalid fill pointer');
  h.set(x, FILL, fixnum(length));
}

/** Every nested sequence describes one axis. A rank-zero initializer is
 * the value itself, including when that value happens to be a sequence. */
function initialize(w: World, dims: readonly number[], item: Word, store: (x: Word) => void, axis = 0): void {
  if (axis === dims.length) return store(item);
  const h = w.heap, info = arrayInfo(h, item);
  const length = dims[axis];
  if (info?.dimensions.length === 1) {
    if ((info.fillPointer ?? info.totalSize) !== length) fault('initial contents do not match array dimensions');
    for (let i = 0; i < length; i++) initialize(w, dims, rowMajorRef(h, item, i), store, axis + 1);
  } else {
    const items = unpack(w, item);
    if (items.length !== length) fault('initial contents do not match array dimensions');
    for (const x of items) initialize(w, dims, x, store, axis + 1);
  }
}

/** Keep the coordinate-wise intersection. Each prefix is linearized using
 * the corresponding shape, since old and new strides may differ. */
function retain(h: Heap, old: Previous, dims: readonly number[], storage: Word) {
  const before = old.info.dimensions;
  if (!old.info.totalSize || !h.length(storage)) return;
  // No callbacks or allocations during retention. Resolve the old logical
  // owner once, then copy contiguous last-axis spans into fresh storage.
  let source = old.word, offset = 0;
  while (h.kind(source) === 'array') {
    offset += number(h.get(source, OFFSET));
    source = h.get(source, TARGET);
  }
  if (!dims.length) return h.copyStorage(source, offset, storage, 0, 1);
  function copy(axis: number, src: number, dst: number) {
    const n = Math.min(before[axis], dims[axis]);
    const a = src * before[axis], b = dst * dims[axis];
    if (axis === dims.length - 1) return h.copyStorage(source, offset + a, storage, b, n);
    for (let i = 0; i < n; i++) copy(axis + 1, a + i, b + i);
  }
  copy(0, 0, 0);
}

function build(w: World, dimensions: readonly number[], element: Element, options: Options,
               old?: Previous, requested?: Word): Word {
  const { heap: h } = w;
  const { adjustable, fillPointer, initialElement, initialContents, displacedTo, offset = 0 } = options;
  const size = totalSize(dimensions);
  if (old && old.info.dimensions.length !== dimensions.length) fault('cannot change array rank');
  if (old && old.info.element !== element) fault('cannot change array element type');
  if (fillPointer !== undefined) {
    if (dimensions.length !== 1) fault('fill pointer requires a vector');
    if (old && old.info.fillPointer === undefined) fault('array has no fill pointer', 'ERROR');
    if (!Number.isInteger(fillPointer) || fillPointer < 0 || fillPointer > size) fault('invalid fill pointer');
  }
  if (initialElement !== undefined && initialContents !== undefined)
    fault('cannot supply both initial element and initial contents');
  const check = (v: Word) => {
    checkElement(w, element, v);
    if (requested !== undefined && requested !== w.t && !w.types.matches(v, requested))
      typeFault(w, v, requested, 'initial element does not match requested array element type');
  };
  let target: Word;
  if (displacedTo !== undefined) {
    if (initialElement !== undefined || initialContents !== undefined) fault('cannot initialize a displaced array');
    const info = requireArray(w, displacedTo);
    if (element !== info.element) fault('displaced array element types differ');
    if (!Number.isInteger(offset) || offset < 0 || offset + size > info.totalSize)
      fault('displaced array exceeds target bounds');
    if (old?.info.adjustable) {
      let cursor: Word | undefined = displacedTo;
      while (cursor !== undefined) {
        if (cursor === old.word) fault('circular array displacement');
        cursor = arrayInfo(h, cursor)!.displacedTo;
      }
    }
    target = displacedTo;
  } else {
    if (options.offset !== undefined) fault('offset requires a displacement target');
    if (initialElement !== undefined) check(initialElement);
    if (element === 'NIL') target = NIL;
    else {
      const kind = element === 'BIT' ? 'bit-vector' : element === 'CHARACTER' ? 'string' :
        element === 'OCTET' ? 'octet-vector' : 'vector';
      const blank = element === 'T' ? NIL : element === 'CHARACTER' ? h.character('\0') : 0n;
      target = h.filled(kind, size, initialElement ?? blank);
    }
    if (initialContents !== undefined) {
      h.scope(keep => {
        keep(target);
        let i = 0;
        initialize(w, dimensions, initialContents, v => { check(v); h.set(target, i++, v); });
      });
    } else if (old && element !== 'NIL') retain(h, old, dimensions, target);
    if (!adjustable && fillPointer === undefined && dimensions.length === 1 && element !== 'NIL') return target;
  }
  const flags = (adjustable ? ADJUSTABLE : 0) | (displacedTo !== undefined ? DISPLACED : 0);
  const fields = [target, fixnum(elements.indexOf(element)), fixnum(flags), fixnum(offset),
    fillPointer === undefined ? NIL : fixnum(fillPointer), ...dimensions.map(fixnum)];
  if (!old?.info.adjustable) return h.allocate('array', fields);
  fields.forEach((v, i) => h.set(old.word, i, v));
  return old.word;
}

export function makeArray(w: World, dimensions: readonly number[], element: Element, options: Options = {}): Word {
  return w.heap.scope(keep => {
    if (options.initialContents !== undefined) keep(options.initialContents);
    return build(w, dimensions, element, options);
  });
}

function rowIndex(w: World, info: ArrayInfo, subscripts: Word[], probe = false) {
  if (subscripts.length !== info.dimensions.length) fault('wrong number of array subscripts');
  let i = 0;
  for (const [axis, word] of subscripts.entries()) {
    const d = info.dimensions[axis], n = integerValue(w, word);
    if (n < 0n || n >= BigInt(d)) {
      if (probe) return -1;
      indexFault(w, word, d);
    }
    i = i * d + Number(n);
  }
  return i;
}

function vectorWithFill(w: World, x: Word) {
  const info = arrayInfo(w.heap, x);
  if (info?.fillPointer === undefined) {
    const test = list(w.heap, [w.cl('SATISFIES'), w.cl('ARRAY-HAS-FILL-POINTER-P')]);
    const type = list(w.heap, [w.cl('AND'), w.cl('VECTOR'), test]);
    typeFault(w, x, type, 'expected a vector with a fill pointer');
  }
  return { info, fill: info.fillPointer };
}

function installConstructors(w: World, r: Registration) {
  const { heap: h, nil } = w;
  const element = w.keyword('ELEMENT-TYPE'), initial = w.keyword('INITIAL-ELEMENT');
  const contents = w.keyword('INITIAL-CONTENTS'), adjustable = w.keyword('ADJUSTABLE');
  const fill = w.keyword('FILL-POINTER'), target = w.keyword('DISPLACED-TO');
  const offset = w.keyword('DISPLACED-INDEX-OFFSET');
  const common = [element, initial, contents, fill, target, offset];
  for (const adjusting of [false, true]) {
    const start = adjusting ? 2 : 1;
    const known = adjusting ? common : [...common, adjustable];
    r.one(adjusting ? 'ADJUST-ARRAY' : 'MAKE-ARRAY', [start], args => {
      const old = adjusting ? { word: args[0], info: requireArray(w, args[0]) } : undefined;
      const shape = args[start - 1], keys = parseKeywords(w, args, start, known);
      const dims = integer(h.kind(shape)) ? [arrayDimension(w, shape)] :
        unpack(w, shape).map(x => arrayDimension(w, x));
      const requested = keys.get(element);
      const kind = requested === undefined ? old?.info.element ?? 'T' : w.types.arrayElement(requested);
      const pointer = keys.get(fill) ?? nil, to = keys.get(target) ?? nil;
      const options: Options = {
        initialElement: keys.get(initial), initialContents: keys.get(contents),
        adjustable: old?.info.adjustable ?? (keys.get(adjustable) ?? nil) !== nil,
        fillPointer: pointer === nil ? old?.info.fillPointer : pointer === w.t ? dims[0] : arrayDimension(w, pointer),
        displacedTo: to === nil ? undefined : to,
        offset: keys.has(offset) ? arrayDimension(w, keys.get(offset)!) : undefined,
      };
      if (pointer !== nil && dims.length !== 1) fault('fill pointer requires a vector');
      return build(w, dims, kind, options, old, requested);
    });
  }
}

function installAccessors(w: World, r: Registration) {
  const { heap: h } = w;
  for (const name of ['AREF', 'ROW-MAJOR-AREF', 'BIT', 'SBIT', 'SVREF', 'CHAR', 'SCHAR']) {
    const ranked = name === 'AREF' || name === 'BIT' || name === 'SBIT';
    function locate(x: Word, indices: Word[]) {
      const info = requireArray(w, x);
      if (name === 'BIT' || name === 'SBIT') {
        if (info.element !== 'BIT' || name === 'SBIT' && !info.simple) {
          const spec = list(h, [w.cl(name === 'SBIT' ? 'SIMPLE-ARRAY' : 'ARRAY'), w.cl('BIT')]);
          typeFault(w, x, spec, name === 'SBIT' ? 'expected a simple bit array' : 'expected a bit array');
        }
      } else if (name === 'CHAR' || name === 'SCHAR') {
        if (!isStringElement(info.element) || info.dimensions.length !== 1 || name === 'SCHAR' && !info.simple)
          typeFault(w, x, name === 'SCHAR' ? 'SIMPLE-STRING' : 'STRING', 'expected a string for ' + name);
      } else if (name === 'SVREF' && (info.element !== 'T' || info.dimensions.length !== 1 || !info.simple))
        typeFault(w, x, 'SIMPLE-VECTOR', 'expected a simple vector');
      const i = ranked ? rowIndex(w, info, indices) : index(w, indices[0], info.totalSize);
      return { info, i };
    }
    r.one(name, ranked ? [1] : 2, ([x, ...indices]) => rowMajorRef(h, x, locate(x, indices).i));
    r.one('SETF:' + name, ranked ? [2] : 3, ([value, x, ...indices]) => {
      const { info, i } = locate(x, indices);
      checkElement(w, info.element, value);
      return rowMajorSet(h, x, i, value);
    });
  }
  r.one('FILL-POINTER', 1, ([x]) => fixnum(vectorWithFill(w, x).fill));
  r.one('SETF:FILL-POINTER', 2, ([value, x]) => {
    const { info } = vectorWithFill(w, x);
    setFillPointer(h, x, index(w, value, info.totalSize + 1));
    return value;
  });
}

export function vectorPush(w: World, value: Word, x: Word, extend: boolean, extension?: Word) {
  const h = w.heap;
  const { info, fill } = vectorWithFill(w, x);
  if (fill === info.totalSize) {
    if (!extend) return w.nil;
    if (!info.adjustable) fault('cannot extend a nonadjustable vector', 'ERROR');
    const extra = extension === undefined ? Math.min(Math.max(fill, 1), arrayDimensionLimit - 1 - fill)
      : arrayDimension(w, extension);
    if (!extra) fault('vector extension must be positive');
    checkElement(w, info.element, value);
    build(w, [fill + extra], info.element, { adjustable: true, fillPointer: fill }, { word: x, info });
  } else checkElement(w, info.element, value);
  rowMajorSet(h, x, fill, value);
  setFillPointer(h, x, fill + 1);
  return fixnum(fill);
}

function installStack(w: World, r: Registration) {
  const { heap: h } = w;
  r.one('VECTOR-POP', 1, ([x]) => {
    const { fill } = vectorWithFill(w, x);
    if (!fill) fault('cannot pop an empty vector', 'ERROR');
    const value = rowMajorRef(h, x, fill - 1);
    setFillPointer(h, x, fill - 1);
    return value;
  });
  for (const extend of [false, true]) {
    r.one(extend ? 'VECTOR-PUSH-EXTEND' : 'VECTOR-PUSH', extend ? [2, 3] : 2, ([value, x, extension]) => {
      return vectorPush(w, value, x, extend, extension);
    });
  }
}

export function installArrays(w: World, r: Registration): void {
  const { heap: h } = w, { one, test, define } = r;
  installConstructors(w, r);
  installAccessors(w, r);
  installStack(w, r);

  test('ARRAYP', 1, ([x]) => arrayInfo(h, x) !== undefined);
  test('ADJUSTABLE-ARRAY-P', 1, ([x]) => requireArray(w, x).adjustable);
  test('ARRAY-HAS-FILL-POINTER-P', 1, ([x]) => requireArray(w, x).fillPointer !== undefined);
  for (const [name, element, simple] of [
    ['VECTORP', undefined, false], ['SIMPLE-VECTOR-P', 'T', true],
    ['STRINGP', 'CHARACTER', false], ['SIMPLE-STRING-P', 'CHARACTER', true],
    ['BIT-VECTOR-P', 'BIT', false], ['SIMPLE-BIT-VECTOR-P', 'BIT', true],
  ] as const) {
    test(name, 1, ([x]) => {
      const info = arrayInfo(h, x);
      return info?.dimensions.length === 1 && (!simple || info.simple)
        && (element === 'CHARACTER' ? isStringElement(info.element) : element === undefined || info.element === element);
    });
  }
  one('ARRAY-ELEMENT-TYPE', 1, ([x]) => elementSpecifier(w, requireArray(w, x).element));
  one('UPGRADED-ARRAY-ELEMENT-TYPE', [1, 2], ([spec, env]) => elementSpecifier(w, w.types.arrayElement(spec, env)));
  one('ARRAY-RANK', 1, ([x]) => fixnum(requireArray(w, x).dimensions.length));
  one('ARRAY-DIMENSION', 2, ([x, axis]) => {
    const { dimensions } = requireArray(w, x);
    return fixnum(dimensions[index(w, axis, dimensions.length)]);
  });
  one('ARRAY-DIMENSIONS', 1, ([x]) => list(h, requireArray(w, x).dimensions.map(fixnum)));
  one('ARRAY-TOTAL-SIZE', 1, ([x]) => fixnum(requireArray(w, x).totalSize));
  one('ARRAY-ROW-MAJOR-INDEX', [1], ([x, ...subs]) => fixnum(rowIndex(w, requireArray(w, x), subs)));
  test('ARRAY-IN-BOUNDS-P', [1], ([x, ...subs]) => rowIndex(w, requireArray(w, x), subs, true) >= 0);
  define('ARRAY-DISPLACEMENT', 1, ([x]) => {
    const info = requireArray(w, x);
    return [info.displacedTo ?? w.nil, fixnum(info.offset)];
  });
}
