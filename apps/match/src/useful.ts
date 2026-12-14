import { any } from './cases.ts';
import type { Pattern } from './cases.ts';
import { specialize, splice, split } from './matrix.ts';
import type { Matrix, Row } from './matrix.ts';
import { construct, resolve } from './types.ts';
import type { Head, Value } from './types.ts';

// Return one concrete vector in candidate minus the union of the matrix.
function witness(m: Matrix, candidate: readonly Pattern[]): Value[] | undefined {
  if (m.rows.some(r => r.patterns.every(p => p.kind === 'any'))) return;
  if (!candidate.length) return [];
  const [p, ...rest] = candidate;
  if (p.kind === 'or') {
    for (const arm of p.arms) {
      const result = witness(m, [arm, ...rest]);
      if (result) return result;
    }
    return;
  }

  function under(h: Head, fields: readonly Pattern[]) {
    const found = witness(specialize(m, 0, h), [...fields, ...rest]);
    if (found) return [construct(h.tag, found.slice(0, fields.length)), ...found.slice(fields.length)];
  }
  if (p.kind === 'test') {
    const h = resolve(m.columns[0].type, p.tag);
    return m.domain.possible(h) ? under(h, p.fields) : undefined;
  }

  const { heads, missing } = split(m, 0);
  if (missing) {
    // Wildcards cover every head. If those rows already cover the
    // tail, no represented constructor can expose a new vector either.
    const tail = witness(specialize(m, 0), rest);
    if (tail) return [m.domain.example(missing), ...tail];
    return;
  }
  for (const h of heads) {
    const found = under(h, h.fields.map(() => any));
    if (found) return found;
  }
}

export interface Redundant {
  readonly clause: string;
  readonly source?: string;
  /** Subject index followed by constructor field or alternative arm indices. */
  readonly arm?: readonly number[];
}

export interface Coverage {
  readonly exhaustive: boolean;
  readonly missing?: readonly Value[];
  readonly redundant: readonly Redundant[];
}

type Context = (part: Pattern) => readonly Pattern[];

// Keep the entire enclosing pattern when testing a nested arm. Each
// earlier arm masks later ones even when this particular clause has a guard.
function inspect(p: Pattern, path: number[], plug: Context, prior: Matrix, row: Row, out: Redundant[]): void {
  if (p.kind === 'test') {
    p.fields.forEach((field, i) => inspect(field, [...path, i],
      sub => plug({ ...p, fields: splice(p.fields, i, [sub]) }), prior, row, out));
  } else if (p.kind === 'or') {
    const rows = prior.rows.slice();
    p.arms.forEach((arm, i) => {
      const location = [...path, i];
      const previous = { ...prior, rows };
      const patterns = plug(arm);
      if (!witness(previous, patterns))
        out.push({ clause: row.clause.id, source: row.clause.source, arm: location });
      else inspect(arm, location, plug, previous, row, out);
      rows.push({ ...row, patterns });
    });
  }
}

export function coverage(m: Matrix): Coverage {
  const redundant: Redundant[] = [];
  const rows: Row[] = [];
  const prior = { ...m, rows };
  for (const row of m.rows) {
    if (!witness(prior, row.patterns)) {
      redundant.push({ clause: row.clause.id, source: row.clause.source });
      continue;
    }
    row.patterns.forEach((p, i) => inspect(p, [i],
      sub => splice(row.patterns, i, [sub]), prior, row, redundant));
    if (row.clause.guard === undefined) rows.push(row);
  }
  const missing = witness(prior, m.columns.map(() => any));
  return { exhaustive: missing === undefined, missing, redundant };
}
