import { tk } from '@go-go-golems/compiler-toolkit';
import { thompson } from './regex.ts';
import type { Regex } from './regex.ts';
import { determinize, minimize, recognizer } from './table.ts';
export * from './regex.ts';
export * from './table.ts';

export function compile(re: Regex, alphabet: readonly string[]) {
  return tk.graph('automata')
    .node('source', () => re)
    .node('alphabet', () => alphabet)
    .node('nfa', ['source'], thompson)
    .node('dfa', ['nfa', 'alphabet'], determinize)
    .node('minimized', ['dfa'], minimize)
    .node('accepts', ['minimized'], recognizer);
}

export { lexer } from './lexer.ts';
export type { Rule, Token } from './lexer.ts';
