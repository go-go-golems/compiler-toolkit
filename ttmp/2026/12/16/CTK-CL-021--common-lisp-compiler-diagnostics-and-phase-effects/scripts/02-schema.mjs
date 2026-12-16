// Assert actual ASDF compile actions, expansion and load order. Each
// invocation owns a private tree and the existing provider implementation.
import assert from 'node:assert/strict';
import { cpSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Session, native, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { fixture } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/20-fixture.mjs';
import { reference } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/20-reference.mjs';

const sbcl = process.argv.includes('--sbcl');
const engine = process.argv.includes('--native') ? native((await import('@go-go-golems/ctk-run/window')).nativeWindow) : undefined;
const revision = 'ctk-cl-021';
const codec = ':CODEC :EXPAND :GENERATED-COMPILE :CODEC :GENERATED-LOAD :REPORT-COMPILE :REPORT-LOAD :RUN';
const all = ':SCHEMA-COMPILE :SCHEMA-LOAD ' + codec;
const components = ['package', 'schema', 'codec', 'report'];

// Manual field locations for the three records in REPORT, independent of
// DEFINE-LAYOUT. Integer shifts operate on BigInt even for the high field.
function expected(version) {
  const records = [[4660n, 5n, 208n], [255n, 1n, 1024n], [7n, 7n, 16777215n]];
  const words = records.map(([id, priority, cents]) =>
    BigInt(version) | (id << 8n) | (priority << 24n) | (cents << 27n));
  return `((${words.join(' ')}) T 16778447 :RANGE :VERSION)`;
}

function check(session, step, version, history) {
  const pkg = session.world.package('RECEIPT-WIRE'), p = printer(session.world);
  const calls = [];
  // Session.call enters the named function directly. Count each generated
  // entry separately so SUMMARY or an evaluation wrapper cannot satisfy
  // the backend assertion on behalf of PACKET or UNPACK.
  function call(name, ...args) {
    const symbol = pkg.intern(name);
    const before = session.describe().native.invocations;
    const result = session.call(symbol, ...args);
    const delta = session.describe().native.invocations - before;
    calls.push(name + '=' + delta);
    assert.equal(delta > 0, Boolean(engine), step + ' ' + name);
    return result;
  }
  const { heap } = session.world;
  const fields = [65535n, 7n, 16777215n].map(n => heap.integer(n));
  const encoded = call('PACKET', ...fields);
  // The largest payload fills bits 8 through 50. The low byte is VERSION.
  assert.deepEqual(encoded, [heap.integer((1n << 51n) - 256n + BigInt(version))]);
  assert.deepEqual(call('UNPACK', ...encoded), fields);
  const packet = call('SUMMARY').map(x => p.print(x));
  const events = session.call(pkg.intern('HISTORY')).map(x => p.print(x));
  console.log('CTK', step, 'PACKET', ...packet, 'NATIVE', ...calls);
  console.log('CTK', step, 'HISTORY', ...events);
  assert.deepEqual(packet, [expected(version)]);
  assert.deepEqual(events, ['(' + history + ')']);
}

fixture([], (world, dir, files) => {
  const root = join(dir, 'receipt-wire');
  cpSync(new URL('receipt-wire', import.meta.url), root, { recursive: true });
  function edit(file, from, to) {
    const path = join(root, file + '.lisp');
    const source = readFileSync(path, 'utf8');
    assert.ok(source.includes(from));
    const { atime, mtime } = statSync(path);
    writeFileSync(path, source.replace(from, to));
    utimesSync(path, atime, mtime);
  }
  function steps(run) {
    run('cold', 1, components, all);
    if (!sbcl) run('warm', 1, [], ':RUN');
    edit('schema', '*version-byte* 1', '*version-byte* 2');
    run('provider', 2, components.slice(1), all);
    edit('codec', 'cents "24"', 'cents "default"');
    run('fallback', 2, components.slice(2), codec);
    edit('codec', 'cents "default"', 'cents "24"');
    run('repaired', 2, components.slice(2), codec);
  }
  function edits(run) {
    if (!sbcl) run('restored', 2, [], ':RUN');
    edit('codec', 'cents "24"', 'cents "default"');
    if (!sbcl) run('restored-fallback', 2, components.slice(2), codec);
    edit('schema', '*version-byte* 2', '*version-byte* 3');
    run('next-version', 3, components.slice(1), all);
  }
  if (sbcl) {
    function forced(step, version) {
      const out = reference(dir, new URL('02-reference.lisp', import.meta.url));
      const observations = out.split('\n').filter(line => /^(PACKET|HISTORY) /.test(line));
      for (const line of observations) console.log('SBCL', step, line);
      assert.deepEqual(observations, ['PACKET ' + expected(version), 'HISTORY (' + all + ')']);
    }
    steps(forced);
    edits(forced);
    return;
  }

  const outputs = new Map();
  function build(app, session) {
    return (step, version, compiled, history) => {
      const done = [];
      app.observe(e => {
        if (e.operation !== 'compile-op' || e.outcome !== 'done') return;
        done.push(e.component);
        assert.ok(e.output);
        outputs.set(e.component, e.output);
      });
      if (step !== 'cold') session.evaluate('(setf receipt-wire::*events* nil)');
      session.evaluate(`(let ((asdf:*compile-file-failure-behaviour* :error))
        (asdf:load-system "receipt-wire"))`);
      console.log('CTK', step, 'COMPILED', done.join(','));
      assert.deepEqual(done, compiled);
      check(session, step, version, history);
    };
  }

  let image;
  world(({ app, session }) => {
    app.sources('/receipt-wire').boot();
    session.use(engine);
    steps(build(app, session));
    image = session.image().save();
  }, revision);

  // Execute the actual emitted files after closing the source session.
  // Only LOAD of the delivered artifacts supplies the definitions.
  const fresh = new Session().files(files).use(engine);
  try {
    assert.deepEqual([...outputs.keys()], components);
    for (const output of outputs.values()) fresh.evaluate('(load ' + JSON.stringify(output) + ')');
    check(fresh, 'compiled-files', 2, ':SCHEMA-LOAD :CODEC :GENERATED-LOAD :REPORT-LOAD :RUN');
  } finally { fresh.close(); }

  let app;
  const restored = restore(image, s => {
    app = systems(s.readEval().use(engine), files).sources('/receipt-wire').artifacts('/cache/', revision).resume();
  });
  try {
    assert.deepEqual(app.actions().describe(), []);
    edits(build(app, restored));
  } finally { restored.close(); }
});
