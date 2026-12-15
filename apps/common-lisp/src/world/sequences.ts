import { arrayDimension, arrayInfo, checkElement, makeArray, rowMajorRef, rowMajorSet, setFillPointer } from './arrays.ts';
import type { Element } from './arrays.ts';
import { index, indexFault, integerValue } from './bounds.ts';
import { eql } from './equality.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import { spine } from './list.ts';
import type { Machine } from './machine.ts';
import type { Registration } from './primitives.ts';
import type { World } from './world.ts';

type Kind = 'LIST' | Element;
type Keep = (x: Word) => Word;
type Sequence = {
  word: Word;
  kind: Kind;
  length: number;
  capacity: number;
  cells?: Word[];
  fill?: number;
  read(i: number): Word;
  write(i: number, value: Word): Word;
};

function store(w: World, array: Word, element: Element, i: number, value: Word) {
  checkElement(w, element, value);
  return rowMajorSet(w.heap, array, i, value);
}

/** Resolve the owner on every vector access, since a Lisp callback may
 * replace its storage. For a list, index the spine once in either direction. */
function sequence(w: World, word: Word, keep?: Keep): Sequence {
  const h = w.heap, info = arrayInfo(h, word);
  if (info?.dimensions.length === 1) {
    return {
      word, kind: info.element, length: info.fillPointer ?? info.totalSize, capacity: info.totalSize,
      fill: info.fillPointer, read: i => rowMajorRef(h, word, i),
      write: (i, x) => store(w, word, info.element, i, x),
    };
  }
  if (word !== w.nil && h.kind(word) !== 'pair') typeFault(w, word, 'SEQUENCE', 'expected a sequence');
  const { cells, tail } = spine(h, word);
  if (tail !== w.nil) typeFault(w, tail, 'LIST', 'expected a proper list');
  if (keep) cells.forEach(keep);
  return {
    word, kind: 'LIST', cells, length: cells.length, capacity: cells.length,
    read: i => h.get(cells[i], 0),
    write: (i, x) => { h.set(cells[i], 0, x); return x; },
  };
}

function range(w: World, seq: Sequence, first: Word = 0n, last: Word = w.nil) {
  const start = index(w, first, seq.length + 1);
  const end = last === w.nil ? seq.length : index(w, last, seq.length + 1);
  if (start > end) indexFault(w, first, end + 1);
  return { start, end };
}

function options(w: World, args: Word[], offset: number, ...names: string[]) {
  const pkg = w.package('KEYWORD');
  const known = names.map(name => pkg.find(name)).filter(key => key !== undefined);
  const pairs = parseKeywords(w, args, offset, known);
  return (name: string) => {
    const key = pkg.find(name);
    return key === undefined ? undefined : pairs.get(key);
  };
}

/** Produce and publish one element at a time. Only the head of the private
 * result must remain rooted during arbitrary Lisp calls and allocations. */
function build(w: World, kind: Kind, length: number, produce?: (i: number) => Word, initialElement?: Word): Word {
  const h = w.heap;
  return h.scope(keep => {
    if (kind !== 'LIST') {
      const result = keep(makeArray(w, [length], kind, { initialElement }));
      if (produce) for (let i = 0; i < length; i++) store(w, result, kind, i, produce(i));
      return result;
    }
    let head = w.nil, tail = w.nil;
    for (let i = 0; i < length; i++) {
      const next = h.cons(produce ? produce(i) : initialElement ?? w.nil, w.nil);
      if (!i) head = keep(next);
      else h.set(tail, 1, next);
      tail = next;
    }
    return head;
  });
}

function resultKind(w: World, type: Word, length: number): Kind | undefined {
  const head = w.heap.kind(type) === 'pair' ? w.heap.get(type, 0) : type;
  const mismatch = () => typeFault(w, w.heap.integer(BigInt(length)), type, 'result length violates sequence type');
  if (head === w.cl('LIST')) return 'LIST';
  if (head === w.cl('CONS')) return length ? 'LIST' : mismatch();
  if (head === w.cl('NULL')) return length ? mismatch() : 'LIST';
  const spec = w.types.arrayType(type);
  if (spec?.rank !== 1n) return;
  const fixed = spec.dimensions?.[0];
  if (fixed !== undefined && fixed !== BigInt(length)) mismatch();
  return spec.elements?.[0] ?? 'T';
}

function tryResult(w: World, type: Word, n: number, produce?: (i: number) => Word, initial?: Word) {
  return w.types.expanded(type, expanded => {
    const kind = resultKind(w, expanded, n);
    if (kind === undefined) return;
    const word = build(w, kind, n, produce, initial);
    if (kind === 'LIST' && !w.types.matches(word, expanded))
      typeFault(w, word, type, 'constructed list does not satisfy sequence type');
    return word;
  });
}

function result(w: World, type: Word, n: number, produce?: (i: number) => Word, initial?: Word) {
  return tryResult(w, type, n, produce, initial)
    ?? typeFault(w, type, 'SEQUENCE', 'expected a concrete sequence result type');
}

export function coerceSequence(w: World, value: Word, type: Word): Word | undefined {
  if (value !== w.nil && w.heap.kind(value) !== 'pair' && arrayInfo(w.heap, value)?.dimensions.length !== 1) return;
  const seq = sequence(w, value);
  return tryResult(w, type, seq.length, seq.read);
}

const twoRanges = ['START1', 'END1', 'START2', 'END2'];
function replace(w: World, target: Sequence, source: Sequence, start1?: Word, end1?: Word, start2?: Word, end2?: Word) {
  const a = range(w, target, start1, end1), b = range(w, source, start2, end2);
  // Distinct views may overlap. Finish all reads before the first write.
  const count = Math.min(a.end - a.start, b.end - b.start);
  const values: Word[] = [];
  for (let i = 0; i < count; i++) values.push(source.read(b.start + i));
  values.forEach((x, i) => target.write(a.start + i, x));
  return target.word;
}

export function installSequences(w: World, { one }: Registration) {
  const seq = (x: Word) => sequence(w, x);
  one('LENGTH', 1, ([x]) => w.heap.integer(BigInt(seq(x).length)));
  one('ELT', 2, ([x, i]) => {
    const s = seq(x);
    return s.read(index(w, i, s.length));
  });
  one('SETF:ELT', 3, ([value, x, i]) => {
    const s = seq(x);
    return s.write(index(w, i, s.length), value);
  });
  one('SUBSEQ', [2, 3], ([x, first, last]) => {
    const s = seq(x), { start, end } = range(w, s, first, last);
    return build(w, s.kind, end - start, i => s.read(start + i));
  });
  one('SETF:SUBSEQ', [3, 4], ([source, target, start, end]) => {
    replace(w, seq(target), seq(source), start, end);
    return source;
  });
  one('REPLACE', [2], args => {
    const get = options(w, args, 2, ...twoRanges);
    return replace(w, seq(args[0]), seq(args[1]), ...twoRanges.map(get));
  });
  one('FILL', [2], args => {
    const s = seq(args[0]), get = options(w, args, 2, 'START', 'END');
    const { start, end } = range(w, s, get('START'), get('END'));
    for (let i = start; i < end; i++) s.write(i, args[1]);
    return s.word;
  });
  for (const op of ['COPY-SEQ', 'REVERSE']) one(op, 1, ([x]) => {
    const s = seq(x);
    return build(w, s.kind, s.length, op === 'REVERSE' ? i => s.read(s.length - 1 - i) : s.read);
  });
  one('NREVERSE', 1, ([x]) => {
    const s = seq(x);
    for (let i = 0, j = s.length - 1; i < j; i++, j--) {
      const left = s.read(i);
      s.write(i, s.read(j));
      s.write(j, left);
    }
    return x;
  });
  one('MAKE-LIST', [1], args => {
    const get = options(w, args, 1, 'INITIAL-ELEMENT');
    return build(w, 'LIST', arrayDimension(w, args[0]), undefined, get('INITIAL-ELEMENT'));
  });
  one('MAKE-SEQUENCE', [2], args => {
    const get = options(w, args, 2, 'INITIAL-ELEMENT');
    return result(w, args[0], arrayDimension(w, args[1]), undefined, get('INITIAL-ELEMENT'));
  });
  one('CONCATENATE', [1], ([type, ...inputs]) => {
    const parts = inputs.map(seq);
    let p = 0, i = 0;
    return result(w, type, parts.reduce((n, s) => n + s.length, 0), () => {
      while (i === parts[p].length) { i = 0; p++; }
      return parts[p].read(i++);
    });
  });
}

type Get = (name: string) => Word | undefined;
type Read = (x: Word) => Sequence;
type Input = Pick<Sequence, 'length' | 'read'>;
type Predicate = (a: Word, b: Word) => boolean;

function* indices(start: number, end: number, reverse: boolean) {
  if (reverse) for (let i = end - 1; i >= start; i--) yield i;
  else for (let i = start; i < end; i++) yield i;
}

/** The destination may be a separate scratch buffer or a fresh result under
 * construction. Take from the left on equality to keep the original order. */
function merge(a: Input, b: Input, takeLeft: Predicate) {
  let i = 0, j = 0;
  return () => {
    if (i === a.length) return b.read(j++);
    if (j === b.length) return a.read(i++);
    const x = a.read(i), y = b.read(j);
    if (takeLeft(x, y)) { i++; return x; }
    j++;
    return y;
  };
}

export function installSequenceCalls(w: World, machine: Machine, r: Registration) {
  const h = w.heap, { nil, t } = w;
  const identity = (x: Word) => x;
  const call = (fn: Word, ...args: Word[]) => machine.call(fn, args)[0] ?? nil;
  const key = (get: Get) => {
    const fn = get('KEY') ?? nil;
    return fn === nil ? identity : (x: Word) => call(fn, x);
  };
  const reverse = (get: Get) => (get('FROM-END') ?? nil) !== nil;
  const number = (n: number) => h.integer(BigInt(n));
  const one = (op: string, min: number, body: (args: Word[], seq: Read) => Word) =>
    r.one(op, [min], args => h.scope(keep => body(args, x => sequence(w, x, keep))));

  for (const op of ['MAP', 'MAP-INTO', 'EVERY', 'SOME', 'NOTEVERY', 'NOTANY']) {
    const map = op === 'MAP', into = op === 'MAP-INTO';
    one(op, map ? 3 : 2, (args, seq) => {
      const target = into ? seq(args[0]) : undefined;
      const fn = args[map || into ? 1 : 0];
      const inputs = args.slice(map || into ? 2 : 1).map(seq);
      const n = inputs.reduce((len, s) => Math.min(len, s.length), target?.capacity ?? Infinity);
      const at = (i: number) => call(fn, ...inputs.map(s => s.read(i)));
      if (map && args[0] !== nil) return result(w, args[0], n, at);
      for (let i = 0; i < n; i++) {
        const x = at(i);
        if (target) target.write(i, x);
        else if (op === 'SOME' && x !== nil) return x;
        else if (op === 'EVERY' && x === nil) return nil;
        else if (op === 'NOTANY' && x !== nil) return nil;
        else if (op === 'NOTEVERY' && x === nil) return t;
      }
      if (target) {
        if (target.fill !== undefined) setFillPointer(h, target.word, n);
        return target.word;
      }
      return op === 'EVERY' || op === 'NOTANY' ? t : nil;
    });
  }
  const scan = ['START', 'END', 'KEY', 'FROM-END'];
  one('REDUCE', 2, (args, seq) => {
    const get = options(w, args, 2, ...scan, 'INITIAL-VALUE'), source = seq(args[1]);
    const { start, end } = range(w, source, get('START'), get('END'));
    const fromEnd = reverse(get), project = key(get);
    let acc = get('INITIAL-VALUE');
    // The next key can allocate. Retain only the current accumulator.
    const release = h.roots(() => acc === undefined ? [] : [acc]);
    try {
      for (const i of indices(start, end, fromEnd)) {
        const x = project(source.read(i));
        acc = acc === undefined ? x : fromEnd ? call(args[0], x, acc) : call(args[0], acc, x);
      }
      return acc ?? call(args[0]);
    } finally { release(); }
  });

  const tests = ['TEST', 'TEST-NOT'];
  function comparison(get: Get): Predicate {
    const fn = get('TEST'), reject = get('TEST-NOT');
    if (fn !== undefined && reject !== undefined) fault('cannot supply both :test and :test-not');
    if (fn !== undefined) return (a, b) => call(fn, a, b) !== nil;
    if (reject !== undefined) return (a, b) => call(reject, a, b) === nil;
    return (a, b) => eql(h, a, b);
  }
  function keyed(get: Get, test: Predicate): Predicate {
    const project = key(get);
    if (project === identity) return test;
    // Protect the second element during the first callback, then the first
    // key while generating the second. MERGE can call its predicate twice.
    return (a, b) => h.scope(keep => {
      keep(b);
      return test(keep(project(a)), keep(project(b)));
    });
  }

  for (const op of ['SEARCH', 'MISMATCH']) one(op, 2, (args, seq) => {
    const get = options(w, args, 2, ...twoRanges, 'KEY', 'FROM-END', ...tests);
    const a = seq(args[0]), b = seq(args[1]), equal = keyed(get, comparison(get));
    const left = range(w, a, get('START1'), get('END1')), right = range(w, b, get('START2'), get('END2'));
    const n = left.end - left.start, m = right.end - right.start, backwards = reverse(get);
    if (op === 'MISMATCH') {
      let matched = 0;
      while (matched < Math.min(n, m)) {
        const i = backwards ? left.end - 1 - matched : left.start + matched;
        const j = backwards ? right.end - 1 - matched : right.start + matched;
        if (!equal(a.read(i), b.read(j))) break;
        matched++;
      }
      if (matched === n && n === m) return nil;
      return number(backwards ? left.end - matched : left.start + matched);
    }
    for (const pos of indices(right.start, right.end - n + 1, backwards)) {
      let k = 0;
      while (k < n && equal(a.read(left.start + k), b.read(pos + k))) k++;
      if (k === n) return number(pos);
    }
    return nil;
  });

  for (const op of ['REMOVE-DUPLICATES', 'DELETE-DUPLICATES']) one(op, 1, (args, seq) => {
    const get = options(w, args, 1, ...scan, ...tests), s = seq(args[0]);
    const { start, end } = range(w, s, get('START'), get('END'));
    const equal = keyed(get, comparison(get)), drop = new Set<number>();
    const backwards = reverse(get), step = backwards ? -1 : 1;
    for (const i of indices(start, end, backwards)) {
      for (let j = i + step; j >= start && j < end; j += step) {
        if (equal(s.read(i), s.read(j))) { drop.add(i); break; }
      }
    }
    return remove(w, s, drop, op === 'DELETE-DUPLICATES');
  });

  for (const op of ['COUNT', 'FIND', 'POSITION', 'REMOVE', 'DELETE', 'SUBSTITUTE', 'NSUBSTITUTE']) {
    const substitute = op === 'SUBSTITUTE' || op === 'NSUBSTITUTE';
    const edit = substitute || op === 'REMOVE' || op === 'DELETE';
    const required = substitute ? 3 : 2;
    for (const suffix of ['', '-IF', '-IF-NOT']) one(op + suffix, required, (args, seq) => {
      const get = options(w, args, required, ...scan, ...(suffix ? [] : tests), ...(edit ? ['COUNT'] : []));
      const item = args[required - 2], s = seq(args[required - 1]), project = key(get);
      const { start, end } = range(w, s, get('START'), get('END'));
      const equal = suffix ? undefined : comparison(get);
      const match = equal ? (x: Word) => equal(item, x)
        : (x: Word) => (call(item, x) !== nil) === (suffix === '-IF');
      const count = edit ? get('COUNT') ?? nil : nil;
      const limit = count === nil ? Infinity : Number(integerValue(w, count));
      const selected = new Set<number>();
      let found = 0;
      for (const i of indices(start, end, reverse(get))) {
        if (found >= limit) break;
        const x = s.read(i);
        // Only FIND needs the original element after a predicate call.
        const yes = op === 'FIND' ? h.scope(keep => match(project(keep(x)))) : match(project(x));
        if (!yes) continue;
        if (op === 'FIND') return x;
        if (op === 'POSITION') return number(i);
        found++;
        if (edit) selected.add(i);
      }
      if (op === 'COUNT') return number(found);
      if (!edit) return nil;
      if (!substitute) return remove(w, s, selected, op === 'DELETE');
      if (op === 'SUBSTITUTE') return build(w, s.kind, s.length, i => selected.has(i) ? args[0] : s.read(i));
      for (const i of selected) s.write(i, args[0]);
      return s.word;
    });
  }

  one('MERGE', 4, (args, seq) => {
    const a = seq(args[1]), b = seq(args[2]), get = options(w, args, 4, 'KEY');
    // MERGE presents the first sequence's key first. If it is not less,
    // the opposite comparison distinguishes a greater key from a tie.
    const takeLeft = keyed(get, (x, y) => call(args[3], x, y) !== nil || call(args[3], y, x) === nil);
    return result(w, args[0], a.length + b.length, merge(a, b, takeLeft));
  });
  for (const op of ['SORT', 'STABLE-SORT']) one(op, 2, (args, seq) => {
    const s = seq(args[0]), get = options(w, args, 2, 'KEY');
    const takeLeft = keyed(get, (x, y) => call(args[1], y, x) === nil);
    // The snapshot holds the original objects even if a comparator mutates
    // the vector. Each merged run receives exactly the items in its inputs.
    return h.scope(keep => {
      let data: Word[] = [];
      for (let i = 0; i < s.length; i++) data.push(keep(s.read(i)));
      let scratch = new Array<Word>(s.length);
      const run = (start: number, length: number): Input => ({ length, read: i => data[start + i] });
      for (let width = 1; width < s.length; width *= 2) {
        for (let i = 0; i < s.length; i += width * 2) {
          const middle = Math.min(i + width, s.length), end = Math.min(i + 2 * width, s.length);
          const next = merge(run(i, middle - i), run(middle, end - middle), takeLeft);
          for (let j = i; j < end; j++) scratch[j] = next();
        }
        [data, scratch] = [scratch, data];
      }
      data.forEach((value, i) => s.write(i, value));
      return s.word;
    });
  });
}

/** A list can unlink cells and a fill-pointer vector can shorten its
 * active prefix. Fixed-size vectors need a new, shorter result. */
function remove(w: World, s: Sequence, drop: Set<number>, destructive: boolean) {
  if (destructive && !drop.size) return s.word;
  if (destructive && s.cells) {
    let out = w.nil;
    for (let i = s.length - 1; i >= 0; i--) if (!drop.has(i)) {
      w.heap.set(s.cells[i], 1, out);
      out = s.cells[i];
    }
    return out;
  }
  let i = 0;
  const next = () => {
    while (drop.has(i)) i++;
    return s.read(i++);
  };
  const n = s.length - drop.size;
  if (destructive && s.fill !== undefined) {
    for (let dst = 0; dst < n; dst++) s.write(dst, next());
    setFillPointer(w.heap, s.word, n);
    return s.word;
  }
  return build(w, s.kind, n, next);
}
