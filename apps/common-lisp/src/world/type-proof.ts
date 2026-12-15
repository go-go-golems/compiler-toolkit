import type { Word } from './heap.ts';
import { includesBands, intersect, type Band } from './type-ranges.ts';
import type { ArrayType } from './types.ts';
import type { World } from './world.ts';

/** Nodes borrow words from the enclosing normalization scope. Only a Lisp
 * type specifier, never a normalized node, may be kept between queries. */
export type Type =
  | { kind: 'name', name: Word }
  | { kind: 'real', bands: Band[] }
  | { kind: 'complex', part: Type }
  | { kind: 'array', shape: ArrayType }
  | { kind: 'cons', car: Type, cdr: Type }
  | { kind: 'member', values: Word[] }
  | { kind: 'and' | 'or', terms: Type[] }
  | { kind: 'not', type: Type }
  | { kind: 'satisfies', fn: Word }
  | { kind: 'signature' };
export type Answer = 'yes' | 'no' | 'unknown';

const decide = (yes: boolean): Answer => yes ? 'yes' : 'no';
export const named = (name: Word): Type => ({ kind: 'name', name });
export const is = (type: Type, name: Word) => type.kind === 'name' && type.name === name;

function all(answers: Answer[]): Answer {
  if (answers.includes('no')) return 'no';
  return answers.includes('unknown') ? 'unknown' : 'yes';
}

function restricted(x: Type): boolean {
  switch (x.kind) {
    case 'member': case 'signature': case 'satisfies': case 'and': case 'or': case 'not': return true;
    case 'complex': return restricted(x.part);
    case 'cons': return restricted(x.car) || restricted(x.cdr);
    default: return false;
  }
}

function arraySubset(a: ArrayType, b: ArrayType) {
  if (b.simple && !a.simple) return false;
  if (b.elements && !a.elements?.every(e => b.elements!.includes(e))) return false;
  if (b.rank !== undefined && b.rank !== a.rank) return false;
  return b.dimensions?.every((d, i) => d === undefined || a.dimensions?.[i] === d) ?? true;
}

/** A proof never invokes SATISFIES, even on an EQL or MEMBER witness. */
export function subset(w: World, left: Type, right: Type,
                       contains: (value: Word, type: Type) => boolean): Answer {
  function disjoint(a: Type, b: Type): boolean {
    if (is(a, w.nil) || is(b, w.nil)) return true;
    if (a.kind === 'real' && b.kind === 'real') return !intersect(a.bands, b.bands).length;
    if (a.kind === 'array' && b.kind === 'array') {
      const x = a.shape, y = b.shape;
      return x.rank !== undefined && y.rank !== undefined && x.rank !== y.rank ||
        x.elements && y.elements && !x.elements.some(e => y.elements!.includes(e)) ||
        !!x.dimensions?.some((d, i) => d !== undefined && y.dimensions?.[i] !== undefined && d !== y.dimensions[i]);
    }
    if (a.kind === 'member' && !restricted(b)) return a.values.every(x => !contains(x, b));
    if (b.kind === 'member' && !restricted(a)) return b.values.every(x => !contains(x, a));
    if (a.kind === 'name' || b.kind === 'name') {
      const x = a.kind === 'name' ? a : b, y = x === a ? b : a;
      if (is(x, w.cl('ATOM'))) return y.kind === 'cons';
      if (is(x, w.cl('SYMBOL')) || is(x, w.cl('CHARACTER')) || is(x, w.cl('STANDARD-CHAR')))
        return ['real', 'array', 'complex', 'cons'].includes(y.kind);
      if (is(x, w.cl('NUMBER'))) return y.kind === 'array' || y.kind === 'cons';
      return false;
    }
    return a.kind !== b.kind && !restricted(a) && !restricted(b);
  }

  function prove(a: Type, b: Type): Answer {
    if (is(a, w.nil) || is(b, w.t)) return 'yes';
    if (a.kind === 'or') return all(a.terms.map(x => prove(x, b)));
    if (b.kind === 'and') return all(b.terms.map(x => prove(a, x)));
    if (a.kind === 'member') {
      if (b.kind === 'member' || !restricted(b)) return decide(a.values.every(value => contains(value, b)));
      if (b.kind === 'or') return all(a.values.map(value => b.terms.some(x => !restricted(x) && contains(value, x)) ? 'yes' : 'unknown'));
    }
    if (b.kind === 'not') {
      if (a.kind === 'not') return prove(b.type, a.type);
      if (disjoint(a, b.type)) return 'yes';
      if (!restricted(a) && prove(a, b.type) === 'yes') return 'no';
      return 'unknown';
    }
    if (a.kind === 'and') {
      if (a.terms.some((x, i) => a.terms.slice(i + 1).some(y => disjoint(x, y)))) return 'yes';
      if (a.terms.some(x => prove(x, b) === 'yes')) return 'yes';
      return 'unknown';
    }
    if (b.kind === 'or') {
      if (b.terms.some(x => prove(a, x) === 'yes')) return 'yes';
      if (!restricted(a) && b.terms.every(x => disjoint(a, x))) return 'no';
      return 'unknown';
    }
    if (a.kind === 'satisfies' || b.kind === 'satisfies' || a.kind === 'signature' ||
        b.kind === 'signature' || a.kind === 'not') return 'unknown';
    if (b.kind === 'member') {
      if (is(a, w.cl('NULL'))) return decide(contains(w.nil, b));
      if (is(a, w.cl('BOOLEAN'))) return decide(contains(w.nil, b) && contains(w.t, b));
      return 'unknown';
    }

    // Every remaining primitive type has a mandatory decision. Negative
    // product results depend on both factors being inhabited.
    if (b.kind === 'name' && b.name === w.cl('ATOM')) {
      if (a.kind === 'cons') return restricted(a) ? 'unknown' : 'no';
      return decide(!is(a, w.t) && !is(a, w.cl('LIST')) && !is(a, w.cl('SEQUENCE')));
    }
    if (a.kind === 'name') return decide(b.kind === 'name' && w.types.derives(a.name, b.name));
    const negative = (): Answer => restricted(a) ? 'unknown' : 'no';
    if (a.kind === 'real') {
      if (b.kind === 'real') return decide(includesBands(a.bands, b.bands));
      return decide(is(b, w.cl('NUMBER')));
    }
    if (a.kind === 'complex') {
      if (b.kind === 'complex') {
        // A part outside the requested type need not occur in a complex.
        // E.g. (OR (EQL 0) SINGLE-FLOAT) adds no nonzero imaginary rational.
        // Numeric bands remove such zeros during normalization.
        const answer = prove(a.part, b.part);
        return answer === 'no' ? negative() : answer;
      }
      return is(b, w.cl('NUMBER')) ? 'yes' : negative();
    }
    if (a.kind === 'array') {
      if (b.kind === 'array') return decide(arraySubset(a.shape, b.shape));
      return decide(is(b, w.cl('SEQUENCE')) && a.shape.rank === 1n);
    }
    if (a.kind === 'cons') {
      if (b.kind === 'cons') {
        const answer = all([prove(a.car, b.car), prove(a.cdr, b.cdr)]);
        return answer === 'no' ? negative() : answer;
      }
      return is(b, w.cl('LIST')) || is(b, w.cl('SEQUENCE')) ? 'yes' : negative();
    }
    return 'unknown';
  }
  return prove(left, right);
}
