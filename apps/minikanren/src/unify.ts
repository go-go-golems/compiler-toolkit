import type { Value } from './terms.ts';

// A branch extends its own substitution. Sibling branches share only immutable tails.
export type Substitution = { readonly id: number; readonly term: Value; readonly next: Substitution } | null;
export type Proof = 'left' | 'right';
export interface Work {
  steps: number;
  calls: number;
  peakPending: number;
  attempts: number;
  checks: number;
  visits: number;
  lookups: number;
  rows: number;
  probes: number;
}

export function walk(t: Value, s: Substitution, work: Work): Value {
  // Older bindings never mention a newer *binding*, but their terms may
  // mention its variable. Start from the head again for each alias.
  while (t !== null && typeof t === 'object' && 'variable' in t) {
    let b = s;
    while (b) {
      work.lookups++;
      if (b.id === t.variable) break;
      b = b.next;
    }
    if (!b) break;
    t = b.term;
  }
  return t;
}

function occurs(id: number, term: Value, s: Substitution, work: Work): boolean {
  work.visits++;
  const t = walk(term, s, work);
  if (t === null || typeof t !== 'object') return false;
  if ('variable' in t) return t.variable === id;
  return occurs(id, t.head, s, work) || occurs(id, t.tail, s, work);
}

// undefined is failure. null is the successful empty substitution.
export function unify(left: Value, right: Value, s: Substitution, proof: Proof | undefined, work: Work): Substitution | undefined {
  const a = walk(left, s, work);
  const b = walk(right, s, work);
  if (a === b) return s;
  if (a !== null && typeof a === 'object' && 'variable' in a) {
    if (b !== null && typeof b === 'object' && 'variable' in b && a.variable === b.variable) return s;
    work.attempts++;
    if (!proof) {
      work.checks++;
      if (occurs(a.variable, b, s, work)) return undefined;
    }
    return { id: a.variable, term: b, next: s };
  }
  if (b !== null && typeof b === 'object' && 'variable' in b) return unify(b, a, s, proof, work);
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return undefined;
  const u = unify(a.head, b.head, s, proof, work);
  if (u === undefined) return undefined;
  return unify(a.tail, b.tail, u, proof, work);
}

export function reify(query: readonly Value[], s: Substitution, work: Work): Value[] {
  const names = new Map<number, number>();
  function visit(term: Value): Value {
    const t = walk(term, s, work);
    if (t === null || typeof t !== 'object') return t;
    if ('variable' in t) {
      if (!names.has(t.variable)) names.set(t.variable, names.size);
      return { variable: names.get(t.variable)! };
    }
    return { head: visit(t.head), tail: visit(t.tail) };
  }
  return query.map(visit);
}
