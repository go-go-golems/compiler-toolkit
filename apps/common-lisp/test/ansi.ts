// Independent ABI translations of selected Dietz cases. See ANSI.md for the pin,
// symbol encoding, and which source-language operations are eliminated here.
import { instantiate } from '@go-go-golems/ctk-run';
import { compile } from '../src/index.ts';
import type { Definition, Form } from '../src/index.ts';

export interface AnsiCase {
  name: string;
  body: Form;
  expected: number[];
  helper?: Definition;
  specials?: Record<string, number>;
}

const vals = (...values: number[]): Form => ['values', ...values];
const tag = ':foo';
const accept = (body: Form): Form => ['catch', tag, body];
const transfer = (body: Form): Form => ['throw', tag, body];
const choose = (condition: boolean, yes: Form, no: Form): Form =>
  ['if', ['=', 1, condition ? 1 : 0], yes, no];

// Distinct symbolic data are represented by negative sentinels, outside the selected
// tests' numeric results. An empty array always means zero values.
const [a, b, c, d, e, good, bad] = [-1, -2, -3, -4, -5, -6, -7];
const surrounded = (result: Form): Form =>
  accept(['progn', vals(a), ['progn', transfer(result), vals(c)]]);

export const ansiCases: AnsiCase[] = [
  ...[0, 1, 2, 3, 4, 10, 15, 19].map(n => {
    const sequence = Array.from({ length: n }, (_, i) => i + 1);
    return { name: 'values.' + n, body: vals(...sequence), expected: sequence };
  }),
  { name: 'if.1', body: choose(true, vals(1), vals(2)), expected: [1] },
  { name: 'if.2', body: choose(false, vals(1), vals(2)), expected: [2] },
  { name: 'if.3', body: choose(true, vals(), vals(a)), expected: [] },
  { name: 'if.5', body: choose(true, vals(a, b, c), vals(d)), expected: [a, b, c] },
  { name: 'if.6', body: choose(false, vals(a), vals(b, c, d)), expected: [b, c, d] },
  { name: 'if.7', body: choose(false, vals(a), vals()), expected: [] },
  { name: 'catch.3', body: accept(vals()), expected: [] },
  { name: 'catch.4', body: accept(vals(1, 2, 3)), expected: [1, 2, 3] },
  { name: 'catch.5', body: surrounded(vals(b)), expected: [b] },
  { name: 'catch.7', body: surrounded(vals()), expected: [] },
  { name: 'catch.8', body: surrounded(vals(1, 2, 3)), expected: [1, 2, 3] },
  { name: 'catch.11', body: accept(['progn', ['call', 'leave', good], vals(bad)]), expected: [good],
    helper: { name: 'leave', params: ['x'], body: transfer(['values', 'x']) } },
  { name: 'progn.5', body: ['progn', vals(), vals()], expected: [] },
  { name: 'progn.6', body: ['progn', vals(1, 2), vals(a, b, c, d, e)], expected: [a, b, c, d, e] },
  { name: 'multiple-value-prog1.4', body: ['multiple-value-prog1', vals(), vals()], expected: [] },
  { name: 'multiple-value-prog1.5', specials: { x: 0, y: 0 }, body:
    ['let', ['x', 0], ['let', ['y', 0],
      ['multiple-value-prog1', ['values', 'x', 'y'],
        ['progn', ['setq', 'x', ['+', 'x', 1]], ['setq', 'y', ['+', 'y', 2]]]]]], expected: [0, 0] },
];

export function runAnsiCase(row: AnsiCase): bigint[] {
  const main = { name: 'main', params: [], body: row.body };
  const { program, decode } = compile({
    entry: main.name,
    specials: row.specials ?? {},
    functions: row.helper ? [main, row.helper] : [main],
  });
  return decode(instantiate(program).invoke('run', [])).values;
}
