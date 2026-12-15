import { any, checkCases } from './cases.ts';
import type { Cases, Clause, Pattern } from './cases.ts';
import { Domain, resolve } from './types.ts';
import type { Head, Tag, Type } from './types.ts';

export type Path = readonly number[];
export interface Column { readonly type: Type; readonly path: Path }
export interface Binding { readonly name: string; readonly path: Path }
export interface Row {
  readonly clause: Clause;
  readonly patterns: readonly Pattern[];
  readonly bindings: readonly Binding[];
}
export interface Matrix {
  readonly columns: readonly Column[];
  readonly rows: readonly Row[];
  readonly domain: Domain;
}

export function checked(cases: Cases): Matrix {
  checkCases(cases);
  const domain = new Domain(cases.types);
  const columns = cases.types.map((type, i) => ({ type, path: [i] }));
  const rows = cases.rows.map(clause => ({ clause, patterns: clause.patterns, bindings: [] }));
  return { columns, rows, domain };
}

function* arms(p: Pattern): Generator<Exclude<Pattern, { kind: 'or' }>> {
  if (p.kind === 'or') {
    for (const member of p.arms) yield* arms(member);
  } else yield p;
}

export function split(m: Matrix, i: number) {
  const type = m.columns[i].type;
  const heads = new Map<Tag, Head>();
  for (const row of m.rows) for (const p of arms(row.patterns[i])) {
    if (p.kind === 'test' && !heads.has(p.tag)) {
      const h = resolve(type, p.tag);
      if (m.domain.possible(h)) heads.set(p.tag, h);
    }
  }
  return { heads: [...heads.values()], missing: m.domain.missing(type, new Set(heads.keys())) };
}

export function splice<T>(xs: readonly T[], i: number, fields: readonly T[]): T[] {
  return [...xs.slice(0, i), ...fields, ...xs.slice(i + 1)];
}

/** An absent head means the default branch, which has no projections. */
export function specialize(m: Matrix, i: number, head?: Head): Matrix {
  const { path } = m.columns[i];
  const projected = head?.fields.map((type, j) => ({ type, path: [...path, j] })) ?? [];
  const rows: Row[] = [];
  for (const row of m.rows) {
    for (const p of arms(row.patterns[i])) {
      if (p.kind === 'test' && p.tag !== head?.tag) continue;
      const fields = p.kind === 'test' ? p.fields : projected.map(() => any);
      const bindings = p.kind === 'any' && p.name !== undefined
        ? [...row.bindings, { name: p.name, path }] : row.bindings;
      rows.push({ clause: row.clause, patterns: splice(row.patterns, i, fields), bindings });
      // A wildcard accepts every subject in this branch. Later arms of
      // this alternative cannot supply a different successful environment.
      if (p.kind === 'any') break;
    }
  }
  return { columns: splice(m.columns, i, projected), rows, domain: m.domain };
}
