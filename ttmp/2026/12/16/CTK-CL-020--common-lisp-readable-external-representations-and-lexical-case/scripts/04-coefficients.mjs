import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Session, native } from '@go-go-golems/ctk-common-lisp';

const file = fileURLToPath(new URL('./04-coefficients.lisp', import.meta.url));
const source = readFileSync(file, 'utf8');
console.log('SBCL');
execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script', file],
  { stdio: ['ignore', 'inherit', 'inherit'] });
for (const mode of ['vm', 'native']) {
  const s = new Session();
  let result = '';
  try {
    if (mode === 'native') s.use(native(nativeWindow));
    s.output(str => { result += str; });
    s.evaluate(source, '04-coefficients.lisp');
    const calls = s.describe().native.invocations;
    assert.equal(calls > 0, mode === 'native');
    console.log(mode, calls, '\n' + result);
    assert.ok(result.includes('0.2140536e-11 2140536 2140537'));
    assert.ok(result.includes('0.7339357e-30 7339357 7339358'));
  } finally { s.close(); }
}
