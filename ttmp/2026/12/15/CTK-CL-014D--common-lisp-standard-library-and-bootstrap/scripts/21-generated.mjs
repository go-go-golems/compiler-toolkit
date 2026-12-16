import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { registry, observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs';
import { Session } from '@go-go-golems/ctk-common-lisp';

const sha = text => createHash('sha256').update(text).digest('hex');
const local = file => fileURLToPath(new URL(file, import.meta.url));
const { previous, read } = registry(process.argv.slice(2));
const ids = readFileSync(local('21-approved.txt'), 'utf8').trimEnd().split('\n');
const generated = [...previous].filter(([, row]) => row.chapter === 'structures' && row.origin === 'generated-or-unlocated');
assert.equal(ids.length, 1279);
assert.deepEqual(generated.map(([id]) => id), ids);
for (const [, row] of generated) assert.equal(row.state, 'pending');
const input = 'structures/structures-02.lsp', macro = 'structures/structures-03.lsp', producer = 'structures/structure-00.lsp';
const { rows, sources, aux } = read(new Set(), {
  driver: local('21-reference.lisp'), mode: 'review', timeout: 10 * 60_000,
  extraSources: [producer, input, macro],
});
assert.equal(sha(sources.get(producer)), '771399d28f03295238b22fc06a5aad71cb8e71efd05988e5f6226c1fca53159a');
assert.equal(sha(sources.get(input)), 'ee6ab3f6c825dda7b9db2e7efe8949e70be40f611ecfe37197fa6de5756e6b76');
assert.equal(sha(sources.get(macro)), '533566ca1c79f90a7b787e3253e91bfff5db61f9aab29316d6193a753ea7e1e5');
assert.equal(sha(aux), 'a235a6ea89e0b1f38be93b220fd4d438a9c97b28b0f28ebf87b88a55d3fb1d9c');
const verified = rows.filter(row => row.length === 9);
assert.deepEqual(verified.map(row => row[0]), ids);
const groups = new Map();
for (const [id, , raw, printed, , literalResult, site, forms, check] of verified) {
  assert(!raw && !literalResult && check.startsWith('checked '), id);
  if (forms) {
    assert(!groups.has(site));
    groups.set(site, { forms, cases: [] });
  }
  groups.get(site).cases.push({ id, printed, expected: check.split(' ').slice(1) });
}
assert.equal(groups.size, 67);
console.log('EXPANSIONS', groups.size, 'REGISTRATIONS', verified.length);

const session = new Session();
let paired = 0, upstream = 0, failed = 0;
const slice = (source, a, b) => source.split('\n').slice(a - 1, b).join('\n');
try {
  session.evaluate('(defpackage #:regression-test (:use #:cl)) (defparameter regression-test::*compile-tests* nil) ' +
    '(defpackage #:cl-test (:use #:cl)) (in-package #:cl-test)');
  // Use the actual upstream helpers. Their source and these offsets are
  // protected by the source digests above. Do not trim the condition checks.
  for (const [a, b] of [[12,32],[74,84],[287,338],[395,402],[409,412],[696,699]])
    session.evaluate(slice(aux, a, b), 'ansi-aux.lsp:' + a);
  for (const [a, b] of [[181,181],[347,347]]) session.evaluate(slice(sources.get(input), a, b), input + ':' + a);

  for (const [site, { forms, cases }] of groups) {
    const source = session.source(forms, site);
    try {
      const all = source.read();
      const [setup, ...checks] = all.children;
      assert.equal(checks.length, cases.length);
      if (setup.value !== session.world.nil) session.evaluate(setup);
      for (const [i, { id, printed, expected }] of cases.entries()) {
        let actual = null, status = 'upstream-only';
        if (printed.includes('*UNIVERSE*')) {
          // No substitutes for real methods, random states or streams.
          assert.match(id, /\/[34]$/);
          upstream++;
        } else {
          try {
            actual = observe(session, session.evaluate(checks[i]));
            assert.deepEqual(actual, expected, id);
            paired++;
            status = 'matched';
          } catch (error) {
            failed++;
            status = 'mismatch';
            console.log('DIFFERENCE', id, JSON.stringify({ error: error.message, expected, actual }));
          }
        }
        console.log(['ROW', id, site, status, sha(printed), JSON.stringify(expected), JSON.stringify(actual)].join('\t'));
      }
    } finally { source.close(); }
  }
} finally { session.close(); }
console.log('PAIRED', paired, 'REFERENCE-ONLY', upstream, 'DIFFERENCES', failed);
assert.equal(upstream, 93);
assert.equal(failed, 0);
assert.equal(paired, 1186);
