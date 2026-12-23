// The same rules as one SQL statement, to compare with. A recursive predicate becomes a recursive table expression. If
// predicates need each other, they share one, with a column that says whose row it is. SQLite reads the recursive table
// once in each part of the UNION, so a rule that uses the recursion twice cannot be said this way.
import type { BoundAtom, Operand, Predicate, Program as Rules, Rule } from '@go-go-golems/ctk-datalog';
import { identity, scalarOf } from './lower.ts';

export interface SqlOptions {
  readonly goal: string;
  /** The names of a table's columns. */
  readonly columns: (table: string) => readonly string[];
}
export class NotSql extends Error {}

const name = (text: string) => '"' + text.replaceAll('"', '""') + '"';
function literal(x: Exclude<Operand, number>): string {
  const value = scalarOf(x);
  return typeof value === 'string' ? "'" + value.replaceAll("'", "''") + "'" : String(value);
}
const numbered = (n: number) => identity(n).map(i => 'c' + i);
const list = (names: readonly string[]) => names.map(name).join(', ');

export function toSql({ bound, plans }: Rules, { goal, columns }: SqlOptions): string {
  const target = bound.rules.find(r => r.head.predicate.name === goal)?.head.predicate;
  if (!target) throw Error('no rule for ' + goal);
  const columnsOf = (p: Predicate) => (p.input ? columns(p.name) : numbered(p.arity));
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

    function select(rule: Rule): string {
      const where: string[] = [];
      const bindings = new Map<number, string>();
      const read = (x: Operand) => (typeof x === 'number' ? bindings.get(x)! : literal(x));
      const from = rule.body.map((atom, i) => {
        const p = atom.predicate;
        const shared = together && inside(atom);
        if (shared) where.push('t' + i + '.which = ' + predicates.indexOf(p));
        atom.args.forEach((x, k) => {
          const column = 't' + i + '.' + name(columnsOf(p)[k]);
          if (typeof x === 'number' && !bindings.has(x)) bindings.set(x, column);
          else where.push(column + ' = ' + read(x));
        });
        return name(shared ? table : p.name) + ' AS t' + i;
      });
      const head = rule.head.args.map(read);
      const row = together
        ? [String(predicates.indexOf(rule.head.predicate)), ...head, ...Array<string>(width - head.length).fill('NULL')]
        : head;
      return (
        'SELECT ' + row.join(', ') + ' FROM ' + from.join(', ') + (where.length ? ' WHERE ' + where.join(' AND ') : '')
      );
    }
    const names = together ? ['which', ...numbered(width)] : numbered(predicates[0].arity);
    const first = rules.filter(r => !r.body.some(inside)).map(select);
    const again = rules.filter(r => r.body.some(inside)).map(select);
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
