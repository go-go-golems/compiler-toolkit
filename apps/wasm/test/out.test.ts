// out.test.ts — a test file run in both checks modes at once writes to different directories (test/out.ts; PR #56's
// review: the gate runs each file and mode as its own item, so native.test.ts with checks off and on can overlap).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('./out.ts', import.meta.url));

test("the tests' output directory depends on the checks mode", () => {
  const dirOf = (tk: string | undefined) => {
    const env: Record<string, string> = { ...(process.env as Record<string, string>) };
    if (tk === undefined) delete env['TK_CHECKS'];
    else env['TK_CHECKS'] = tk;
    return execFileSync(process.execPath, ['--input-type=module', '-e', `import { testOut } from ${JSON.stringify(OUT)}; console.log(testOut('native'))`], { env, encoding: 'utf8' }).trim();
  };
  const off = dirOf(undefined);
  const on = dirOf('1');
  assert.match(off, /out\/checks-off\/native$/);
  assert.match(on, /out\/checks-on\/native$/);
  assert.equal(dirOf('0'), off);
});
