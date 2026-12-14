import { tk } from '@go-go-golems/compiler-toolkit';
import { alternatives } from './regex.ts';
import type { Regex } from './regex.ts';
import { determinize, minimize } from './table.ts';
import type { Dfa } from './table.ts';

export interface Rule { name: string; pattern: Regex }
export interface Token { name: string; start: number; end: number }

function scanner(table: Dfa & { outputs: number[] }, names: string[]) {
  const { start, next, alphabet, outputs } = table;
  const columns = new Map(alphabet.map((s,i) => [s,i]));
  const dead = next.findIndex((row,i) => outputs[i] < 0 && row.every(j => j === i));
  return function* scan(input: readonly string[]): Generator<Token> {
    for (let offset=0; offset<input.length;) {
      let q=start, winner=-1, end=offset;
      for (let i=offset; i<input.length; i++) {
        const c = columns.get(input[i]);
        if (c === undefined) break;
        q = next[q][c];
        if (q === dead) break;
        if (outputs[q] >= 0) {
          winner = outputs[q];
          end = i+1;
        }
      }
      if (winner < 0) throw new Error('no rule at token ' + offset);
      yield { name:names[winner], start:offset, end };
      offset = end;
    }
  };
}

/** Maximal munch. Ties go to the earliest rule. Spans index tokens, not UTF-16 units. */
export function lexer(rules: readonly Rule[], alphabet: readonly string[]) {
  return tk.graph('lexer')
    .node('rules', () => rules)
    .node('alphabet', () => alphabet)
    .node('nfa', ['rules'], rs => alternatives(rs.map(r => r.pattern)))
    .node('dfa', ['nfa','alphabet'], (nfa, symbols) => {
      const dfa = determinize(nfa, symbols);
      const outputs = dfa.subsets.map(row => nfa.exits.findIndex(q => row.includes(q)));
      if (outputs[dfa.start] >= 0) throw new Error('nullable rule ' + outputs[dfa.start]);
      return { ...dfa, outputs };
    })
    .node('minimized', ['dfa'], dfa => {
      const m = minimize(dfa, dfa.outputs);
      return { ...m, outputs:m.groups.map(([q]) => dfa.outputs[q]) };
    })
    .node('scan', ['minimized','rules'], (m,rs) => scanner(m,rs.map(r => r.name)));
}
