// What ends a program that would improve its best values for ever.
import type { Row } from './parser.ts';
import type { Predicate } from './resolve.ts';
import { tupleKey } from './relation.ts';

/** A row with a best value, and the row of the round before whose value is a part of it. */
export interface Origin { readonly predicate: Predicate; readonly row: Row; readonly from?: Origin }

/** Both executors look for an endless line after so many rounds, and then whenever the number of rounds has doubled. */
export const PATIENCE = 64;

/**
 * `line` is a row, its origin, the origin of that one, and so on. If a key occurs twice, then these rules have made a
 * better value from their own result, and they can do so again without end. There are only so many keys, and only so
 * many rows without an origin. So a program that never ends has such a line behind every row that is late enough.
 */
export function endless(line: Iterable<Pick<Origin, 'predicate' | 'row'>>): Error | undefined {
  const names: string[] = [], seen = new Map<string, number>();
  for (const { predicate: { name, aggregate }, row } of line) {
    const rest = row.slice(0, -1), key = name + ' ' + tupleKey(rest), first = seen.get(key);
    if (first !== undefined) {
      const circle = names.slice(first).reverse(), shown = circle.length > 8 ? [...circle.slice(0, 7), `… ${circle.length - 7} more`] : circle;
      return Error(`the ${aggregate} improves without end, each time around ${[...shown, circle[0]].join(' -> ')}`);
    }
    const columns = rest.map(v => typeof v === 'object' ? JSON.stringify(v.text) : v).join();
    seen.set(key, names.push(columns ? `${name}(${columns})` : name) - 1);
  }
}
export function* originsOf(last: Origin | undefined): Generator<Origin> { for (let at = last; at; at = at.from) yield at; }
