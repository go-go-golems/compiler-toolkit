import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const forms = readFileSync(new URL('./10-classes.lisp', import.meta.url), 'utf8').trimEnd().split(/\n(?=[(*])/);
const definition = form => form.startsWith('(def');
const source = '(setq *print-pretty* nil)\n' + forms.map(form =>
  definition(form) ? form : '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n');
const reference = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'],
  { input: source, encoding: 'utf8' }).trim().split('\n');
console.log(JSON.stringify({ reference }));
assert.equal(reference.length, forms.filter(form => !definition(form)).length);
if (process.argv.includes('reference')) process.exit(0);
await import('../../../../../../apps/common-lisp/test/classes.test.ts');
const { Session, printer } = await import('@go-go-golems/ctk-common-lisp');
const session = new Session(), show = printer(session.world);
try {
  const actual = [];
  for (const [i, form] of forms.entries()) {
    const result = session.evaluate(form, 'class-' + i + '.lisp');
    if (!definition(form)) actual.push('(' + result.map(x => show.print(x)).join(' ') + ')');
    session.world.heap.collect();
  }
  console.log(JSON.stringify({ actual }));
  assert.deepEqual(actual, reference);
} finally { session.close(); }
