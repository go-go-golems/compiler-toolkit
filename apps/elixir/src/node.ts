import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Source } from './ast.ts';

/** One short-lived parser process per module. The input is never evaluated. */
export function parse(input: string, file = 'input.ex'): Source {
  const script = fileURLToPath(new URL('./quote.exs', import.meta.url));
  return JSON.parse(execFileSync('elixir', [script, file], { input, encoding: 'utf8', stdio: 'pipe' }));
}
