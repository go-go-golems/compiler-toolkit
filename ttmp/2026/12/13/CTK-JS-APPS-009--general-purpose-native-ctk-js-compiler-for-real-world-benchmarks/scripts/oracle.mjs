// Use the same Function body and this binding as the JS benchmark harness.
// Direct execution of input.js inherits the workspace's ESM strictness.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { node22 } from '../../../../../../tools/bench-js/js.ts';
const driver = resolve(import.meta.dirname, '../../../../../../tools/bench-js/js/node-run.cjs');
export const release = execFileSync(node22(), ['--version'], { encoding: 'utf8' }).trim();

export function oracle(file) {
  const out = execFileSync(node22(), [driver, file], { stdio: 'pipe' });
  if (out.toString().startsWith('uncaught ')) throw new Error(out.toString());
  return out;
}
