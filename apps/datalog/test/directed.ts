// Small programs over three input relations, for tests that name their rows.
import { datalog } from '../src/index.ts';
import type { Row } from '../src/index.ts';
import { open, withMid } from '../src/mid.ts';

export const compile = (source: string) => datalog.compiler(source, s => s.input('c', 1).input('f', 1).input('w', 3));
/** The database, and linear memory on both engines. */
export const databases = (source: string, rows = 16) => {
  const g = withMid(compile(source), { rows });
  return [datalog.open(g.get('program')), open(g.get('mid')), open(g.get('mid'), { engine: 'mid' })] as const;
};
/** Rows in one line, sorted: `a1 b2`. */
export const text = (rows: readonly Row[]) => rows.map(r => r.map(v => typeof v === 'object' ? JSON.stringify(v.text) : v).join('')).sort().join(' ');
export const message = (work: () => unknown): string => { try { work(); } catch (error) { return (error as Error).message; } return 'accepted'; };
