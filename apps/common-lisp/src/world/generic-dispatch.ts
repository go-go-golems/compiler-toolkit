import { eql, equal } from './equality.ts';
import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import type { World } from './world.ts';

export type Signature = {
  required: number; optional: number; rest: boolean; keys?: Word[]; allowOtherKeys: boolean;
};
export type Specializer = { cls: Word } | { eql: Word };
export type Method = {
  object: Word; signature: Signature; qualifiers: Word[]; specializers: Specializer[];
  body: Word | ((args: Word[]) => Word[]); direct?: boolean;
  owner?: Generic; inline?: boolean; initargs?: boolean;
};
export type Generic = {
  name: Word; fn: Word; methods: Method[]; signature?: Signature; parameters?: Word[];
  order: number[]; revision: number; combination: Word[];
};
export type Selection = { precedence: (readonly Word[])[]; methods: Method[]; keys?: Set<Word>; plan?: Word };

const trailing = (s: Signature) => s.rest || s.keys !== undefined;

export function congruent(g: Signature, m: Signature) {
  if (g.required !== m.required || g.optional !== m.optional || trailing(g) !== trailing(m))
    fault('incongruent method lambda list', 'ERROR');
  if (g.keys && m.keys && !m.allowOtherKeys && !g.keys.every(k => m.keys!.includes(k)))
    fault('method must accept all generic keywords', 'ERROR');
}

export function arity(g: Generic, args: Word[]) {
  const s = g.signature;
  if (!s) return;
  if (args.length < s.required) fault('too few arguments to generic function');
  if (!trailing(s) && args.length > s.required + s.optional) fault('too many arguments to generic function');
}

export function sameSpecializers(w: World, left: Specializer[], right: Specializer[]) {
  return left.length === right.length && left.every((a, i) => {
    const b = right[i];
    return 'cls' in a ? 'cls' in b && a.cls === b.cls : 'eql' in b && eql(w.heap, a.eql, b.eql);
  });
}

export function agreement(w: World, m: Method, qualifiers: Word[], specs: Specializer[]) {
  return m.qualifiers.length === qualifiers.length &&
    m.qualifiers.every((q, i) => equal(w, 'EQUAL', q, qualifiers[i])) &&
    sameSpecializers(w, m.specializers, specs);
}

/** Only required arguments affect applicability. A rank of -1 is more
 * specific than the first class in a precedence list. A missing class
 * rules out the method before ranks enter the comparison. */
export function select(w: World, g: Generic, args: Word[]): Selection {
  const precedence = g.order.map(i => w.types.classPrecedence(w.types.classOf(args[i])));
  const applicable: { method: Method; ranks: number[] }[] = [];
  candidates: for (const method of g.methods) {
    const ranks: number[] = [];
    for (let j = 0; j < g.order.length; j++) {
      const i = g.order[j], spec = method.specializers[i];
      if ('eql' in spec) {
        if (!eql(w.heap, spec.eql, args[i])) continue candidates;
        ranks.push(-1);
      } else {
        const rank = precedence[j].indexOf(spec.cls);
        if (rank < 0) continue candidates;
        ranks.push(rank);
      }
    }
    applicable.push({ method, ranks });
  }
  applicable.sort((a, b) => {
    for (let i = 0; i < a.ranks.length; i++) if (a.ranks[i] !== b.ranks[i]) return a.ranks[i] - b.ranks[i];
    return 0;
  });
  const methods = applicable.map(item => item.method);
  if (g.signature?.allowOtherKeys || methods.some(m => m.signature.allowOtherKeys)) return { precedence, methods };
  const keys = new Set(g.signature?.keys);
  for (const method of methods) for (const name of method.signature.keys ?? []) keys.add(name);
  return { precedence, methods, keys };
}

/** CLHS 7.6.5. Validate against the union before entering any method.
 * System initialization methods forward ordered slot initargs and check
 * them against effective slots plus the introspected method keyword set. */
export function validateKeys(w: World, g: Generic, selection: Selection, args: Word[]) {
  const s = g.signature!;
  if (!s.keys && !selection.methods.some(m => m.signature.keys)) return;
  if (selection.methods.some(m => m.initargs)) return;
  const at = s.required + s.optional;
  if (args.length > at) parseKeywords(w, args, at, [...(selection.keys ?? [])], !selection.keys);
}
