// The same rules as one SQL statement, to compare with. A recursive predicate becomes a recursive table expression. If
// predicates need each other, they share one, with a column that says whose row it is. SQLite reads the recursive table
// once in each part of the UNION, so a rule that uses the recursion twice cannot be said this way.
import type { BoundAtom, Operand, Predicate, Program as Rules, Rule } from '@go-go-golems/ctk-datalog';
import { identity, notPositive, scalarOf } from './lower.ts';
import type { Column } from './vdbe.ts';

export interface SqlOptions {
  readonly goal: string;
  readonly columns: (table: string) => readonly Column[];
}
export class NotSql extends Error {}

/** An expression, with what SQL knows about it when it is compared. */
interface Term {
  readonly text: string;
  /** The types it prefers: A for none, B for text, C for numbers. For a constant, those it can be compared with. */
  types: string;
  mayBeNull: boolean;
  readonly constant?: boolean;
  readonly collated?: boolean;
  /** A column of type REAL. */
  readonly real?: boolean;
}
const name = (text: string) => '"' + text.replaceAll('"', '""') + '"';
function literal(x: Exclude<Operand, number>): Term {
  const value = scalarOf(x);
  return typeof value === 'string'
    ? { text: "'" + value.replaceAll("'", "''") + "'", types: 'AB', mayBeNull: false, constant: true }
    : { text: String(value), types: 'AC', mayBeNull: false, constant: true };
}
/**
 * Two terms are equal in the rules if they are the same value, and NULL is a value. SQL's `=` never finds NULL, it
 * converts one side if the two prefer different types, which `+` prevents, and it may take K for k.
 */
function equal(column: Term, x: Term): string {
  const same = x.constant
    ? [...column.types].every(t => x.types.includes(t))
    : column.types.length === 1 && column.types === x.types;
  return (
    (same ? '' : '+') +
    column.text +
    (column.mayBeNull && x.mayBeNull ? ' IS ' : ' = ') +
    (same || x.constant ? '' : '+') +
    x.text +
    (column.collated || x.collated ? ' COLLATE BINARY' : '')
  );
}
/**
 * A term that becomes a column of a derived table. That column takes after it, and must not fold case. It must not be
 * REAL either, because SQLite turns every integer in such a column into a floating-point number when it reads it.
 */
const passedOn = (x: Term): Term =>
  x.real || x.collated
    ? {
        ...x,
        text: (x.real ? '+' : '') + x.text + (x.collated ? ' COLLATE BINARY' : ''),
        types: x.real ? 'A' : x.types,
      }
    : x;
const numbered = (n: number) => identity(n).map(i => 'c' + i);
const list = (names: readonly string[]) => names.map(name).join(', ');

export function toSql(rules: Rules, { goal, columns }: SqlOptions): string {
  const { bound, plans } = rules;
  const refused = notPositive(rules);
  if (refused) throw new NotSql(refused);
  const target = bound.rules.find(r => r.head.predicate.name === goal)?.head.predicate;
  if (!target) throw Error('no rule for ' + goal);
  /** The columns of the derived tables so far, which take after the rules that fill them. */
  const derived = new Map<Predicate, Term[]>();
  const columnsOf = (p: Predicate): readonly Term[] =>
    derived.get(p) ??
    columns(p.name).map(({ name: text, affinity, notNull, collated }) => ({
      text,
      types: affinity < 'C' ? affinity : 'C',
      mayBeNull: !notNull,
      collated,
      real: affinity === 'E',
    }));
  const tables: string[] = [];

  for (const {
    component: { predicates, rules, recursive },
  } of plans) {
    const inside = (a: BoundAtom) => predicates.includes(a.predicate);
    const together = recursive && predicates.length > 1;
    const width = Math.max(...predicates.map(p => p.arity));
    const table = together ? predicates.map(p => p.name).join('+') : predicates[0].name;
    const twice = rules.find(r => r.body.filter(inside).length > 1);
    if (twice) throw new NotSql('a rule for ' + twice.head.predicate.name + ' uses the recursion twice');
    const narrow = Math.min(...predicates.map(p => p.arity)); // a shared table has NULL behind a narrower row
    for (const p of predicates)
      derived.set(
        p,
        numbered(p.arity).map((text, i) => ({ text, types: i < narrow ? '' : 'A', mayBeNull: false })),
      );

    function select(rule: Rule): string {
      const where: string[] = [];
      const bindings = new Map<number, Term>();
      const read = (x: Operand) => (typeof x === 'number' ? bindings.get(x)! : literal(x));
      const from = rule.body.map((atom, i) => {
        const p = atom.predicate;
        const shared = together && inside(atom);
        if (shared) where.push('t' + i + '.which = ' + predicates.indexOf(p));
        const own = columnsOf(p);
        atom.args.forEach((x, k) => {
          const column = { ...own[k], text: 't' + i + '.' + name(own[k].text) };
          if (typeof x === 'number' && !bindings.has(x)) bindings.set(x, column);
          else where.push(equal(column, read(x)));
        });
        return name(shared ? table : p.name) + ' AS t' + i;
      });
      const terms = rule.head.args.map(x => passedOn(read(x)));
      terms.forEach((x, k) => {
        learn(rule.head.predicate, k, x);
      });
      const head = terms.map(x => x.text);
      const row = together
        ? [String(predicates.indexOf(rule.head.predicate)), ...head, ...Array<string>(width - head.length).fill('NULL')]
        : head;
      return (
        'SELECT ' + row.join(', ') + ' FROM ' + from.join(', ') + (where.length ? ' WHERE ' + where.join(' AND ') : '')
      );
    }
    /** A rule puts `x` into column `k`. In a shared table the column is every predicate's. */
    function learn(p: Predicate, k: number, x: Term): void {
      for (const q of predicates) {
        const column = derived.get(q)![k];
        if (!column) continue;
        const types = [...new Set(column.types + (x.constant ? 'A' : x.types))].sort().join('');
        const mayBeNull = column.mayBeNull || (p === q && x.mayBeNull);
        if (types === column.types && mayBeNull === column.mayBeNull) continue;
        Object.assign(column, { types, mayBeNull });
        changed = true;
      }
    }
    const names = together ? ['which', ...numbered(width)] : numbered(predicates[0].arity);
    let first: string[];
    let again: string[];
    let changed: boolean;
    // A comparison depends on the columns' types, and those on every rule.
    do {
      changed = false;
      first = rules.filter(r => !r.body.some(inside)).map(select);
      again = rules.filter(r => r.body.some(inside)).map(select);
    } while (changed);
    // SQLite wants a part without recursion.
    if (!first.length) first.push('SELECT ' + names.map(() => 'NULL').join(', ') + ' WHERE 0');
    const parts = [...first, ...again];
    if (parts.length === 1) parts[0] = parts[0].replace('SELECT', 'SELECT DISTINCT'); // no UNION that would do it
    tables.push(name(table) + '(' + list(names) + ') AS (\n  ' + parts.join('\n  UNION ') + ')');
    if (together)
      predicates.forEach((p, i) => {
        const own = list(numbered(p.arity));
        tables.push(
          name(p.name) + '(' + own + ') AS (SELECT ' + own + ' FROM ' + name(table) + ' WHERE which = ' + i + ')',
        );
      });
  }
  return 'WITH RECURSIVE ' + tables.join(',\n') + '\nSELECT ' + list(numbered(target.arity)) + ' FROM ' + name(goal);
}
