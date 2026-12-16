import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { native, printer, Session, type NativeLink, type Specialization } from '../src/index.ts';
import { web } from './native-web.ts';

function fixture(t: TestContext, link: NativeLink) {
  const s = new Session(), display = printer(s.world);
  t.after(() => s.close());
  const choices: Specialization[] = [];
  const target = native(link).specialize(c => { choices.push(c); return true; });
  function install(forms: string) {
    s.use(target).evaluate(forms);
    s.use();
  }
  function run(form: string, ...expected: string[]) {
    const before = s.describe().native;
    assert.deepEqual(s.evaluate(form).map(x => display.print(x)), expected, form);
    const after = s.describe().native;
    return {
      hits: after.fast - before.fast, misses: after.misses - before.misses,
      calls: (after.requests.call ?? 0) - (before.requests.call ?? 0),
      packed: after.stackRuns - before.stackRuns,
    };
  }
  return { s, target, choices, install, run };
}

for (const [name, link] of [['native', nativeWindow], ['WebAssembly', web]] as const) {
  test(name + ' orders Unicode scalars and validates every argument of an exact character relation', t => {
    const { install, run, choices } = fixture(t, link);
    install(`(defun compare-chars (x y z)
               (values (char= x) (char= x y z) (char<= x y z) (char>= z y x)
                       (char< x y) (char> z x) (char/= y z)))
             (defun check-all (x y z) (char< x y z))
             (defun slow-chars (x y z) (values (char/= x y z) (char-equal x y)))`);
    const hit = run(String.raw`(compare-chars #\A #\水 #\😀)`, 'T', 'NIL', 'T', 'T', 'T', 'T', 'T');
    assert.deepEqual(hit, { hits: 7, misses: 0, calls: 0, packed: 0 });
    run(String.raw`(compare-chars #\x #\x #\x)`, 'T', 'T', 'T', 'T', 'NIL', 'NIL', 'NIL');
    // A trailing zero preserves the tag of a bitwise OR of the operands.
    // The preceding false comparison must not suppress its type condition.
    const miss = run(String.raw`(handler-case (check-all #\z #\a 0) (type-error (c) (type-error-datum c)))`, '0');
    assert.equal(miss.misses, 1);
    assert.equal(miss.calls, 1);
    const fallback = run(String.raw`(slow-chars #\A #\a #\A)`, 'NIL', 'T');
    assert.equal(fallback.calls, 2);
    assert(!choices.some(c => c.kind === 'call' &&
      (c.operator === 'CHAR-EQUAL' || (c.operator === 'CHAR/=' && c.arity > 2))));
  });

  test(name + ' shares the character guard with restartable loops and packed recursive calls', t => {
    const { target, install, run, choices } = fixture(t, link);
    target.stack(65536 / 8); // one Mid page
    install(String.raw`(defun count-matches (c n)
                        (let ((tot 0))
                          (dotimes (i n tot) (when (char= c #\A) (incf tot)))))
                      (defun scan-down (c n)
                        (if (zerop n) (char<= #\a c #\z) (scan-down c (1- n))))`);
    assert(choices.some(c => c.kind === 'loop'));
    run(String.raw`(count-matches #\A 3)`, '3');
    run(String.raw`(count-matches #\a 3)`, '0');
    const hit = run(String.raw`(scan-down #\a 4)`, 'T');
    assert.equal(hit.packed, 1);
    assert.equal(hit.calls, 0);
    run('(handler-case (scan-down 0 4) (type-error () :bad))', ':BAD');
  });
}
