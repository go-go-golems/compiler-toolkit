/** Positional Core records shared by compiled units and runtime images.
 * A numeric binding ID never passes through the reference table. */
import { verifyCore } from './analyze.ts';
import { arrayRankLimit } from './arrays.ts';
import type { Binding, CoreProgram, Expr, Init, Lambda, Params, Span } from './core.ts';
import type { Word } from './heap.ts';

import { flag, id, index, list, oneOf, optional, reference, row, text, type Field, type Fields, type Move, type Read, type Ref } from './wire.ts';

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
