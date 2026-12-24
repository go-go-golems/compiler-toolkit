// The evaluator of Chapter 15 of the textbook as a reference: `not`, min and max, computed layer by layer. It shares no code with src.
import { createRequire } from 'node:module';
import type { Row } from '../src/index.ts';
import { tupleKey } from '../src/relation.ts';
import type { Edit } from './random.ts';

createRequire(import.meta.url)('@go-go-golems/ctk-logic-textbook/engines')(15);
const { Strata } = globalThis as unknown as { Strata: {
  program(text: string): object;
  /** throws if a relation depends on its own negation, or uses a value that can still change in a way that is not safe */
  stratify(program: object): unknown;
  evaluate(program: object): Map<string, Iterable<readonly (string | number)[]>>;
} };

export const sorted = (rows: Iterable<Row>): string[] => Array.from(rows, tupleKey).sort();
const read = (rules: string, facts: readonly Edit[] = []) => Strata.program([
  ...facts.map(({ name, row }) => `${name}(${row.map(v => typeof v === 'object' ? 'text_' + v.text : String(v))}).`),
  // The textbook does not mix the two in one relation (random.ts).
  rules.replaceAll('not ', '\\+ ').replace(/^(v\(.*)count\(\w+\)(?=\) :-)/gm, '$1sum(1)'),
].join('\n'));

/**
 * The rows of each relation, sorted as `sorted` does. A quoted string is a symbol there that begins with `text_`.
 * Undefined if the textbook fails where we do not: it computes a sum before it tests the negated goals of the rule, so it
 * also adds values of rows that a negated goal excludes.
 */
export function reference(rules: string, facts: readonly Edit[]): ((name: string) => string[]) | undefined {
  let found: ReturnType<typeof Strata.evaluate>;
  try { found = Strata.evaluate(read(rules, facts)); } catch (error) {
    if (/needs numbers/.test(String(error)) && rules.split('\n').some(rule => /\(.* \+ .*:-.*not /.test(rule))) return undefined;
    throw error;
  }
  return name => sorted(Array.from(found.get(name) ?? [], row => row.map(v => typeof v === 'number' ? BigInt(v) : v.startsWith('text_') ? { text: v.slice(5) } : v)));
}
export function refuses(rules: string): boolean {
  try { Strata.stratify(read(rules)); return false; } catch { return true; }
}
