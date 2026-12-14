import { NIL, TRUE } from './atoms.ts';
import type { Definition, Form, Scalar } from './forms.ts';

// Resolved library routines use the same caller-owned result area, stack and
// control-flow lowering as user definitions. Source names cannot contain '#'.
const a = '#a', b = '#b', head = '#head', tail = '#tail';
const one = (x: Scalar): Form => ['values', x];
const bind = (name: string, value: Form, body: Form): Form => ['bind', [name], value, body, NIL];
const empty = (x: Scalar, yes: Form, no: Form): Form => ['if', ['=', x, NIL], yes, no];
const cells = (body: Form) => bind(head, ['car', a], bind(tail, ['cdr', a], body));

export function listRoutine(op: 'EQUAL' | 'EQUALP' | 'TREE-EQUAL' | 'LENGTH' | 'REVERSE' | 'APPEND' | 'COPY-LIST' | 'SUBSEQ'): Definition {
  const name = '#' + op;
  const recur = (...args: Scalar[]): Form => ['call', name, ...args];
  const binary = (body: Form): Definition => ({ name, params: [a, b], body });
  switch (op) {
    case 'TREE-EQUAL':
    case 'EQUALP':
    case 'EQUAL': {
      const atomic: Form = op === 'TREE-EQUAL' ? one(NIL) : ['text', op, a, b];
      const whenPair = (x: Scalar, body: Form) =>
        bind('#pair', ['consp', x], empty('#pair', atomic, body));
      const compare = bind('#other', ['car', b],
        bind('#same', recur(head, '#other'), empty('#same', one(NIL),
          bind('#rest', ['cdr', b], recur(tail, '#rest')))));
      return binary(['if', ['=', a, b], one(TRUE), whenPair(a, whenPair(b, cells(compare)))]);
    }
    case 'LENGTH':
      return { name, params: [a], body: bind('#text', ['text', 'STRINGP', a],
        empty('#text', empty(a, one(0n), bind(tail, ['cdr', a],
          bind('#n', recur(tail), one(['+', '#n', 2n])))), ['text', 'TEXT-LENGTH', a])) };
    case 'REVERSE':
      return binary(bind('#text', ['text', 'STRINGP', a], empty('#text',
        empty(a, one(b), cells(bind('#next', ['cons', head, b], recur(tail, '#next')))),
        ['text', 'REVERSE-TEXT', a])));
    case 'SUBSEQ': {
      const end = '#end', next = '#next';
      const limit = empty(end, one(NIL), one(['-', end, 2n]));
      const include = cells(bind('#rest', recur(tail, 0n, next), ['cons', head, '#rest']));
      const skip = bind(tail, ['cdr', a], recur(tail, ['-', b, 2n], next));
      return { name, params: [a, b, end], body: empty(a, one(NIL),
        ['if', ['=', end, 0n], one(NIL), bind(next, limit, ['if', ['=', b, 0n], include, skip])]) };
    }
    case 'COPY-LIST':
      return { name, params: [a], body: bind('#pair', ['consp', a], empty('#pair', one(a),
        cells(bind('#rest', recur(tail), ['cons', head, '#rest'])))) };
    case 'APPEND':
      return binary(empty(a, one(b), cells(bind('#rest', recur(tail, b), ['cons', head, '#rest']))));
  }
}

const accessors = ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH', 'SEVENTH', 'EIGHTH', 'NINTH', 'TENTH'];
export function selector(op: string): string | undefined {
  const n = accessors.indexOf(op);
  if (n >= 0) return 'D'.repeat(n) + 'A';
  if (op === 'REST') return 'D';
  if (/^C[AD]{1,4}R$/.test(op)) return op.slice(1, -1).split('').reverse().join('');
}
