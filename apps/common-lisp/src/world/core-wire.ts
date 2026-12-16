/** Positional Core records shared by compiled units and runtime images.
 * A numeric binding ID never passes through the reference table. */
import { verifyCore } from './analyze.ts';
import { arrayRankLimit } from './arrays.ts';
import type { Binding, CoreProgram, Expr, Init, Lambda, Params, Span } from './core.ts';
import type { Word } from './heap.ts';

type Ref = (word: Word) => number;
type Read = (index: number, symbol: boolean) => Word;
type Move = (word: Word) => Word;
type Field<T> = {
  write(value: T, ref: Ref): unknown;
  read(value: unknown, word: Read): T;
  map(value: T, move: Move): T;
};
type Fields<T> = { [K in keyof T]-?: Field<T[K]> };

// A codec for each field both documents its wire type and specifies whether
// a detached in-memory copy relocates that field. Optional fields use null.
function row<T>(fields: Fields<T>): Field<T> {
  const keys = Object.keys(fields) as (keyof T)[];
  return {
    write: (v, ref) => keys.map(k => fields[k].write(v[k], ref)),
    read(v, word) {
      if (!Array.isArray(v) || v.length !== keys.length) throw Error('invalid Core record');
      const result = {} as T;
      for (const [i,k] of keys.entries()) result[k] = fields[k].read(v[i], word);
      return result;
    },
    map(v, move) {
      const result = {} as T;
      for (const k of keys) result[k] = fields[k].map(v[k], move);
      return result;
    },
  };
}

function list<T>(field: Field<T>): Field<T[]> {
  return {
    write: (v, ref) => v.map(x => field.write(x, ref)),
    read(v, word) {
      if (!Array.isArray(v)) throw Error('invalid Core list');
      return v.map(x => field.read(x, word));
    },
    map: (v, move) => v.map(x => field.map(x, move)),
  };
}
function optional<T>(field: Field<T>): Field<T | undefined> {
  return {
    write: (v, ref) => v === undefined ? null : field.write(v, ref),
    read: (v, word) => v === null ? undefined : field.read(v, word),
    map: (v, move) => v === undefined ? undefined : field.map(v, move),
  };
}
function scalar<T>(read: (v: unknown) => T): Field<T> {
  return { write: v => v, read, map: v => v };
}
function oneOf<const T extends string>(...values: T[]) {
  return scalar<T>(v => {
    const match = values.find(x => x === v);
    if (match === undefined) throw Error('invalid Core field, expected ' + values.join(' or '));
    return match;
  });
}
const flag = scalar(v => {
  if (typeof v !== 'boolean') throw Error('invalid Core flag');
  return v;
});
const text = scalar(v => {
  if (typeof v !== 'string') throw Error('invalid Core string');
  return v;
});
function index(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw Error('invalid Core index');
  return v;
}
const id = scalar(index);
function reference(symbol: boolean): Field<Word> {
  return { write: (v, ref) => ref(v), read: (v, word) => word(index(v), symbol), map: (v, move) => move(v) };
}
const name = reference(true);
const target: Field<number | Word> = {
  write: (v, ref) => typeof v === 'number' ? ['local', v] : ['global', ref(v)],
  read(v, word) {
    if (Array.isArray(v) && v.length === 2) {
      if (v[0] === 'local') return index(v[1]);
      if (v[0] === 'global') return word(index(v[1]), true);
    }
    throw Error('invalid Core assignment target');
  },
  map: (v, move) => typeof v === 'number' ? v : move(v),
};

const forms = new Map<string, Field<Expr>>();
const expr: Field<Expr> = {
  write: (v, ref) => forms.get(v.tag)!.write(v, ref),
  read(v, word) {
    const field = Array.isArray(v) && forms.get(v[0]);
    if (!field) throw Error('unknown Core expression');
    const e = field.read(v, word);
    if (e.span.start > e.span.end) throw Error('invalid Core source span');
    return e;
  },
  map: (v, move) => forms.get(v.tag)!.map(v, move),
};
const init = row<Init>({ id, init: expr });
const ids = list(id), args = list(expr);
const span = row<Span>({ file: text, start: id, end: id });
const context = oneOf('one', 'all', 'discard');

// Some union members share a shape (CALL and MVCALL, for example).
// Distribute over members so adding even one optional field requires a codec.
type Payload<E, K> = E extends { tag: infer Tags }
  ? K extends Tags ? Omit<E, 'tag' | 'context' | 'span'> : never
  : never;
const variants = {
  literal: { value: reference(false) },
  read: { id },
  global: { name },
  function: { name },
  set: { target, value: expr },
  if: { test: expr, then: expr, else: expr },
  seq: { forms: args },
  let: { bindings: list(init), body: expr, sequential: flag, recursive: flag },
  lambda: { id },
  call: { fn: expr, args },
  mvCall: { fn: expr, args },
  defun: { name, id },
  specialDef: { name, init: optional(expr), always: flag },
  values: { args },
  progv: { names: expr, values: expr, body: expr },
  mvBind: { ids, value: expr, body: expr },
  mvProg1: { value: expr, body: expr },
  block: { id, body: expr },
  return: { id, value: expr },
  catch: { key: expr, body: expr },
  throw: { key: expr, value: expr },
  protect: { value: expr, cleanup: expr },
  tagbody: { id, forms: args },
  go: { id, index: id },
} satisfies { [K in Expr['tag']]: Fields<Payload<Expr, K>> };
for (const tag of Object.keys(variants) as Expr['tag'][]) {
  // Indexing by the same tag preserves the correlation checked above.
  const fields = { tag: oneOf(tag), context, span, ...variants[tag] };
  forms.set(tag, row<Expr>(fields as Fields<Expr>));
}

const opt = { id, init: expr, supplied: optional(id) };
const params = row<Params>({
  required: ids,
  optional: list(row(opt)),
  rest: optional(id),
  keys: optional(list(row({ ...opt, keyword: name }))),
  allowOtherKeys: flag,
  aux: list(init),
});
const program = row<CoreProgram>({
  bindings: list(row<Binding>({
    name, kind: oneOf('lexical', 'function', 'special', 'exit'),
    owner: id, assigned: flag, captured: flag,
  })),
  lambdas: list(row<Lambda>({ params, body: expr, captures: ids, doc: optional(text), name: optional(name) })),
});

/** Map every Word, including global SET targets, in a fresh copy. */
export function mapCore(core: CoreProgram, move: Move): CoreProgram {
  return program.map(core, move);
}
export function encodeCore(core: CoreProgram, ref: Ref): unknown {
  return program.write(core, ref);
}
export function decodeCore(value: unknown, word: Read): CoreProgram {
  const core = program.read(value, word);
  // Match the reader's recursion budget, including nested lambda bodies.
  verifyCore(core, arrayRankLimit);
  return core;
}
