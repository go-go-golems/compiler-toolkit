import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { Session } from '@go-go-golems/ctk-common-lisp';

const probe = join(import.meta.dirname, '02-probe.lisp');
const oracle = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit',
  '--disable-debugger', '--script', probe], { encoding: 'utf8' });
console.log(oracle.trim());
// Synchronous debugger reads must leave the next complete command for the outer loop.
const input = 'λ\n:continue\n';
const read = execFileSync(process.execPath, ['--input-type=module', '-e', `
  import { readSync } from 'node:fs';
  const byte = Buffer.alloc(1), line = [];
  while (readSync(0, byte, 0, 1, null)) {
    line.push(byte[0]);
    if (byte[0] === 10) {
      process.stdout.write(Buffer.from(line).toString('utf8'));
      line.length = 0;
    }
  }
`], { input, encoding: 'utf8' });
assert.equal(read, input);
console.log('Synchronous UTF-8 line input preserved two consecutive lines');
const s = new Session();
for (const text of ['(handler-case (error "message") (error () 42))',
    '(find-restart (quote continue))', '(make-condition (quote simple-error))', '(signal (quote simple-condition))']) {
  try { console.log('OBSERVED', text, s.evaluate(text).map(String)); }
  catch (error) { console.log('UNAVAILABLE', text, error.message); }
}
s.close();
