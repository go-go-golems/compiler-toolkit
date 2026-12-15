import { error, type Span } from './parse.ts';

export type Type =
  | { readonly kind: 'Int' | 'Bool' }
  | { readonly kind: 'variable'; readonly id: number }
  | { readonly kind: 'arrow' | 'pair'; readonly left: Type; readonly right: Type };
export interface Scheme { readonly variables: readonly number[]; readonly type: Type }
export const int: Type = Object.freeze({ kind: 'Int' });
export const bool: Type = Object.freeze({ kind: 'Bool' });
export const arrow = (left: Type, right: Type): Type => Object.freeze({ kind: 'arrow', left, right });
export const pair = (left: Type, right: Type): Type => Object.freeze({ kind: 'pair', left, right });
export const mono = (type: Type): Scheme => ({ variables: [], type });

export function free(t: Type, ids = new Set<number>()): Set<number> {
  if (t.kind === 'variable') ids.add(t.id);
  else if ('left' in t) { free(t.left, ids); free(t.right, ids); }
  return ids;
}

export function equal(a: Type, b: Type): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind) return false;
  if ('left' in a && 'left' in b) return equal(a.left, b.left) && equal(a.right, b.right);
  return a.kind !== 'variable' || b.kind === 'variable' && a.id === b.id;
}

// Simultaneous substitution. An instantiation witness is already in the caller's scope.
export function replace(t: Type, lookup: (id: number) => Type | undefined): Type {
  if (t.kind === 'variable') return lookup(t.id) ?? t;
  if (!('left' in t)) return t;
  const l = replace(t.left, lookup), r = replace(t.right, lookup);
  if (l === t.left && r === t.right) return t;
  return t.kind === 'pair' ? pair(l,r) : arrow(l,r);
}

export function instance(s: Scheme, args: readonly Type[]): Type {
  if (s.variables.length !== args.length) throw Error('type argument arity mismatch');
  return replace(s.type, id => args[s.variables.indexOf(id)]);
}

export function display(t: Type | Scheme): string {
  const names = new Map<number, string>();
  function name(n: number) {
    if (!names.has(n)) {
      const i = names.size;
      names.set(n, i < 26 ? String.fromCharCode(97 + i) : 't' + i);
    }
    return names.get(n)!;
  }
  function print(x: Type): string {
    switch (x.kind) {
      case 'Int': case 'Bool': return x.kind;
      case 'variable': return name(x.id);
      case 'pair': return '(' + print(x.left) + ' * ' + print(x.right) + ')';
      case 'arrow': {
        const left = print(x.left);
        return (x.left.kind === 'arrow' ? '(' + left + ')' : left) + ' -> ' + print(x.right);
      }
    }
  }
  if ('kind' in t) return print(t);
  const prefix = t.variables.length ? 'forall ' + t.variables.map(name).join(' ') + '. ' : '';
  return prefix + print(t.type);
}

export class Solver {
  private next = 0;
  private readonly solutions = new Map<number, Type>();
  readonly work = { constraints: 0, visits: 0, variables: 0 };

  fresh(): Type {
    this.work.variables++;
    return Object.freeze({ kind: 'variable', id: this.next++ });
  }

  // Normalize links at observation boundaries. Quantified IDs are never unified again:
  // lookup freshens them before exposing a type to the solver.
  apply(t: Type): Type {
    this.work.visits++;
    return replace(t, id => {
      const link = this.solutions.get(id);
      if (!link) return;
      const resolved = this.apply(link);
      this.solutions.set(id, resolved);
      return resolved;
    });
  }

  unify(a: Type, b: Type, at: Span, reason: string): void {
    this.work.constraints++;
    const x = this.apply(a), y = this.apply(b);
    if (equal(x,y)) return;
    if (x.kind === 'variable' || y.kind === 'variable') {
      const [v,t] = x.kind === 'variable' ? [x,y] : [y,x];
      if (v.kind !== 'variable') throw Error('expected variable');
      if (free(t).has(v.id)) error(at, 'infinite type in ' + reason + ' (' + display(t) + ')');
      this.solutions.set(v.id, t);
    } else if (x.kind === y.kind && 'left' in x && 'left' in y) {
      this.unify(x.left,y.left,at,reason);
      this.unify(x.right,y.right,at,reason);
    } else error(at, 'incompatible types in ' + reason + ': ' + display(x) + ' and ' + display(y));
  }
}
