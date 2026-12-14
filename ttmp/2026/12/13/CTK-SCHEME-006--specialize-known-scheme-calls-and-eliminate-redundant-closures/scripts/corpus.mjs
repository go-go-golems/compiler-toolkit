import { readFileSync } from 'node:fs';
import { programs } from '../../CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/scripts/programs.mjs';
const path = new URL('../../CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/sources/final.jsonl', import.meta.url);
const guile = new Map(readFileSync(path, 'utf8').trim().split('\n').map(line => {
  const row = JSON.parse(line);
  return [row.name, row.guile];
}));
export const corpus = programs.map(p => ({ ...p, expected: guile.get(p.name) }));
