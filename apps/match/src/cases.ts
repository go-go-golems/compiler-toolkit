import { Documented } from '@go-go-golems/compiler-toolkit';
import { declarations, resolve, sameType, Variant } from './types.ts';
import type { Tag, Type } from './types.ts';

export type Pattern =
  | { readonly kind: 'any'; readonly name?: string }
  | { readonly kind: 'test'; readonly tag: Tag; readonly fields: readonly Pattern[] }
  | { readonly kind: 'or'; readonly arms: readonly Pattern[] };

export const any: Pattern = Object.freeze({ kind: 'any' });
function test(tag: Tag, fields: Pattern[]): Pattern {
  return Object.freeze({ kind: 'test', tag, fields: Object.freeze(fields) });
}

const patterns = Object.freeze({
  any: (): Pattern => any,
  bind: (name: string): Pattern => Object.freeze({ kind: 'any', name }),
  true: () => test(true, []),
  false: () => test(false, []),
  literal: (value: boolean | number) => test(value, []),
  ctor: (name: string, ...fields: Pattern[]) => test(name, fields),
  tuple: (...fields: Pattern[]) => test(null, fields),
  or: (first: Pattern, second: Pattern, ...more: Pattern[]): Pattern =>
    Object.freeze({ kind: 'or', arms: Object.freeze([first, second, ...more]) }),
});

export type Patterns = typeof patterns;
export interface Clause {
  readonly id: string;
  readonly guard?: string;
  readonly source?: string;
  readonly patterns: readonly Pattern[];
}

export class Cases extends Documented {
  readonly name: string;
  #types: readonly Type[] = [];
  #rows: Clause[] = [];

  constructor(name: string) {
    super();
    this.name = name;
  }

  inputs(first: Type, ...more: Type[]): this {
    if (this.#types.length) throw Error('inputs already declared');
    this.#types = Object.freeze([first, ...more]);
    return this;
  }

  row(id: string, build: (p: Patterns) => readonly Pattern[], guard?: string, source?: string): this {
    if (this.#rows.some(r => r.id === id)) throw Error('duplicate clause ' + id);
    this.#rows.push(Object.freeze({ id, patterns: Object.freeze([...build(patterns)]), guard, source }));
    return this;
  }

  use(fragment: (c: this) => void): this { fragment(this); return this; }
  get types(): readonly Type[] { return this.#types; }
  get rows(): readonly Clause[] { return this.#rows; }

  seal(): this {
    if (!this.types.length) throw Error('expected at least one subject');
    for (const t of declarations(this.types)) if (t instanceof Variant) t.seal();
    Object.freeze(this.#rows);
    return this;
  }
}

function check(p: Pattern, type: Type, bound: Map<string, Type>): void {
  if (p.kind === 'any') {
    if (p.name !== undefined) {
      if (bound.has(p.name)) throw Error('duplicate binder ' + p.name);
      bound.set(p.name, type);
    }
    return;
  }
  if (p.kind === 'test') {
    const h = resolve(type, p.tag);
    if (h.fields.length !== p.fields.length) throw Error('wrong constructor arity');
    p.fields.forEach((field, i) => check(field, h.fields[i], bound));
    return;
  }
  // All arms must furnish the same environment before checking the next column.
  const alternatives = p.arms.map(arm => {
    const copy = new Map(bound);
    check(arm, type, copy);
    return copy;
  });
  const first = alternatives[0];
  for (const env of alternatives.slice(1)) {
    if (env.size !== first.size) throw Error('alternative bindings disagree');
    for (const [name, t] of first)
      if (!env.has(name) || !sameType(t, env.get(name)!)) throw Error('alternative bindings disagree');
  }
  for (const [name, t] of first) bound.set(name, t);
}

export function checkCases(cases: Cases): void {
  cases.seal();
  for (const row of cases.rows) {
    if (row.patterns.length !== cases.types.length) throw Error('wrong subject count for ' + row.id);
    const bound = new Map<string, Type>();
    try {
      row.patterns.forEach((p, i) => check(p, cases.types[i], bound));
    } catch (error) {
      throw Error((row.source ?? row.id) + ': ' + (error as Error).message);
    }
  }
}
