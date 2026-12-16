// Compare all policies on the same live artifact and independent observations.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Heap, World, native, printer, Session } from '@go-go-golems/ctk-common-lisp';
import { web } from '../../../../../../apps/common-lisp/test/native-web.ts';

const source = readFileSync(new URL('./40-program.lisp', import.meta.url), 'utf8');
const training = ['numeric', 'counter', 'visitor', 'parser'];
const held = ['wide', 'escaped', 'bytes', 'defaults'];
const names = [...training, ...held];
const expected = (name, n) => {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += ({
    numeric: i*i + (n-i)*(n-i), counter: 3*(i+1)+1, visitor: i+16, parser: i%2 ? 46 : 51,
    wide: i, escaped: i%2 ? i : 0, bytes: 255-i, defaults: i%2 ? 4*i+3 : 3*i+1,
  })[name];
  return String(sum);
};
// Zero trips, both parities including adjacent transitions and the complete
// hexadecimal digit range. Exercise the decimal parser's failure exits too.
const cases = names.flatMap(name => [0, 1, 2, 3, 16].map(n => ({
  name, form: '(' + name + '-batch ' + n + ')', value: expected(name, n),
})));
if (process.argv.includes('--sbcl')) {
  const input = source + '\n' + cases.map(({ form }) => '(format t "~D~%" ' + form + ')').join('\n');
  const observed = execFileSync('sbcl', ['--noinform', '--no-userinit', '--no-sysinit', '--disable-debugger', '--script'],
    { input, encoding: 'utf8' }).trim().split('\n');
  assert.deepEqual(observed, cases.map(c => c.value));
  console.log('SBCL', JSON.stringify(observed));
} else {
  const compiler = new Session();
  const stages = new Set();
  const file = tk.instrument({ after(e) { if (e.kind === 'stage') stages.add(e.name); } },
    () => compiler.compile(source, '40-program.lisp'));
  for (const stage of ['core', 'bytecode', 'cl.read', 'cl.expand-head', 'cl.verify-bytecode']) assert(stages.has(stage), stage);
  console.log('compiled', file.describe(), [...stages]);
  compiler.close();

  for (const [label, link, plan, select, stress] of [
    ['vm'],
    ['general', nativeWindow, mid.standard, () => false],
    ['calls', nativeWindow, mid.standard, c => c.kind === 'call'],
    ['combined', nativeWindow, mid.standard, () => true, true],
    ['baseline', nativeWindow, mid.baseline, () => true],
    ['web', web, mid.standard, () => true],
  ]) {
    const heap = new Heap({ stress, verify: true });
    const session = new Session(new World(heap));
    const out = printer(session.world);
    const seen = new Set();
    try {
      if (link) session.use(native(link).plan(plan).specialize(select));
      tk.instrument({ after(e) { if (e.kind === 'stage') seen.add(e.name); } }, () => session.load(file));
      if (link) for (const stage of ['flow', 'sites', 'mid', 'cl.verify-sites']) assert(seen.has(stage), stage);
      if (link === nativeWindow) for (const stage of ['window.target', 'window.assemble', 'window.open'])
        assert(seen.has(stage), stage);
      if (label === 'general') assert(seen.has('window.loader'));
      session.use(); // VM drivers ensure that only the definitions are counted.
      const before = session.describe().native;
      for (const { form, value } of cases) {
        const actual = session.evaluate(form).map(w => out.print(w));
        assert.deepEqual(actual, [value], label + ' ' + form + ' => ' + actual + ' expected ' + value);
      }
      for (const [text, reason] of [['(2+3', /missing right/], ['8+', /missing operand/], ['4)', /trailing/]])
        assert.throws(() => session.evaluate('(parse-expression "' + text + '")'), reason);
      const after = session.describe().native;
      if (link) {
        assert(after.entries > before.entries);
        assert(after.steps > before.steps);
        for (const name of ['call', 'read', 'set', 'go', 'resume', 'closure']) assert(after.requests[name], name);
        assert.equal(after.fast > 0, label !== 'general');
        assert.equal(after.misses > 0, label !== 'general');
        assert.equal(after.kernelHits > 0, !['general','calls'].includes(label));
        assert.equal(after.kernelMisses > 0, !['general','calls'].includes(label));
      } else assert.equal(after.regions, 0);
      heap.collect();
      heap.verify();
      console.log(JSON.stringify({ label, cases: cases.length, malformed: 3, stages: [...seen], ...after }));
    } finally { session.close(); }
    const { linked, released, liveBytes } = session.describe().native;
    assert.equal(released, linked);
    assert.equal(liveBytes, 0);
  }
}
