import assert from 'node:assert/strict';
import { Session, native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const source = fileURLToPath(new URL('./87-fields.lisp', import.meta.url));
const reference = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit',
  '--disable-debugger', '--script', source], { encoding: 'utf8' });
console.log('SBCL\n' + reference);
const observations = new Map([['SBCL', reference]]);
for (const mode of ['vm', 'native']) {
  const s = new Session();
  let observed = '';
  try {
    if (mode === 'native') s.use(native(nativeWindow));
    s.output(text => { observed += text; });
    s.evaluate(readFileSync(source, 'utf8'), '87-fields.lisp');
    const calls = s.describe().native.invocations;
    assert.equal(calls > 0, mode === 'native');
    console.log('INVOCATIONS', mode, calls);
    console.log(mode + '\n' + observed);
    observations.set(mode, observed);
  } finally { s.close(); }
}

for (const [platform, log] of observations) {
  const cases = log.split('\n').filter(line => line.startsWith('COEFFICIENT '));
  assert.equal(cases.length, 6); // 87-decimal-vm.txt, 88-qualified-vm.json and 88-main-native.json
  for (const row of cases) {
    const [, places, exponent, m, b, n, d, near, den, same, rendered] = row.split(' ');
    // The recorded values are positive, with a negative binary exponent.
    if (BigInt(m) * BigInt(d) !== (BigInt(n) << -BigInt(b)) || same !== 'T')
      throw Error('sample lost its floating-point identity: ' + row);
    const scale = 10n ** (BigInt(places) - BigInt(exponent));
    function digits(num, divisor) {
      const p = BigInt(num) * scale, q = BigInt(divisor);
      const low = p / q, delta = 2n * (p % q) - q;
      return { midpoint: delta < 0n ? 'below' : delta > 0n ? 'above' : 'tie',
        nearest: (delta < 0n ? [low] : delta > 0n ? [low + 1n] : [low, low + 1n]).map(String) };
    }
    const exact = digits(n, d), rationalized = digits(near, den);
    console.log('COEFFICIENT-CHECK', JSON.stringify({ platform, places, exponent, rendered,
      exact, rationalized }));
    if (platform !== 'SBCL')
      assert.ok(exact.nearest.some(significant => rendered === '0.' + significant + 'e' + exponent));
  }
}
