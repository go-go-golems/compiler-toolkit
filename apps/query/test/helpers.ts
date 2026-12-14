// helpers.ts — what the tests share: the corpus, the workbench's reference outputs, and observing a result.
import { readFileSync } from 'node:fs';
import type { Row, QueryMeta } from '../src/model.ts';

export const SCHEMAS = ['shop', 'uni', 'graph', 'star'] as const;
export const corpus = (schema: string) => readFileSync(new URL(`../corpus/${schema}.sql`, import.meta.url), 'utf8');

/** The catalog's row counts / 200: the work cost executes every alternative on a database of those sizes. */
export const scaled = (source: string) => source.replace(/\bROWS (\d+)/g, (_, rows) => `ROWS ${Math.ceil(Number(rows) / 200)}`);

export interface ReferenceQuery {
  readonly name: string;
  readonly origin: string;
  readonly rewritten: string;
  readonly joins: Record<string, unknown>;
  readonly physical: string;
  readonly strategy: { readonly chosen: string; readonly costs: Record<string, number> };
  readonly work: { readonly chosen: string; readonly costs: Record<string, number> };
  readonly results: readonly (readonly string[] | { readonly error: string })[];
}
/** The workbench's outputs for a schema (written by the ticket's scripts/02-reference-outputs.mjs). */
export const reference = (schema: string): { queries: ReferenceQuery[] } =>
  JSON.parse(readFileSync(new URL(`reference/${schema}.json`, import.meta.url), 'utf8'));

/** A result as the workbench observes it: each row's output values as JSON, sorted for a bag. */
export function rowTexts(meta: QueryMeta, rows: readonly Row[]): string[] {
  const texts = rows.map(r => JSON.stringify(meta.output.map(c => r[c.id])));
  return meta.ordered ? texts : texts.sort();
}
