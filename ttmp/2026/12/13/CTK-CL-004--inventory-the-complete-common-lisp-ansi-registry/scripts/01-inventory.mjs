import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { compileSource } from '@go-go-golems/ctk-common-lisp';
import { instantiate } from '@go-go-golems/ctk-run';

import { features, blocker } from './03-blockers.mjs';

const [cache, coverage, previous] = process.argv.slice(2);
const baseline = JSON.parse(readFileSync(join(coverage, 'sources/ansi-registry.json')));
const archive = join(cache, 'archives', 'ansi-test-' + baseline.revision + '.tar.gz');
assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'),
  '751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9');
const old = new Set(readFileSync(join(previous, 'sources/ansi-output.txt'), 'utf8')
  .split('\n').filter(x => x.startsWith('ok ')).map(x => x.split(' ')[2].toUpperCase()));
// Augment the earlier reviewed expressions with the remaining 19 accepted
// originals identified in the first full compiler probe. Never infer permission
// to run an arbitrary test solely from the compiler accepting its syntax.
const approved = new Set([...old,
  'SETF-VAR', 'SETQ.1', 'SETQ.2', 'SETQ.3', 'SETQ.4', 'SETF.1', 'SETF.2', 'SETF.3', 'SETF.4',
  'EQL.ORDER.1', 'T.1', '=.ORDER.1', 'PLUS.1', 'PLUS.ORDER.1', 'PLUS.ORDER.2',
  'INCF.1', 'DECF.1', 'MISC.246', 'MISC.271',
]);
assert.equal(old.size, 127);
assert.equal(approved.size, 146);
const lists = readFileSync(join(import.meta.dirname, '05-reviewed-lists.txt'), 'utf8').trim().split('\n');
assert.equal(lists.length, 103); // inspected originals from the three CTK-CL-005 probes
for (const name of lists) approved.add(name);
assert.equal(approved.size, 146 + lists.length);
const text = readFileSync(join(import.meta.dirname, '06-reviewed-text.txt'), 'utf8').trim().split('\n');
assert.equal(text.length, 186); // reviewed CTK-CL-006 originals
for (const name of text) approved.add(name);
assert.equal(approved.size, 146 + lists.length + text.length);
// Use decimal scalar values for text, including whitespace and NUL, so each
// result remains one wire token and cannot be confused with a symbol.
function observe(x) {
  if (typeof x !== 'object') return String(x);
  if ('character' in x) return '#C' + x.character.codePointAt(0);
  if ('string' in x) return '#S' + [...x.string].map(c => c.codePointAt(0)).join('.');
  return '(' + observe(x.car) + ',' + observe(x.cdr) + ')';
}
const cwd = mkdtempSync(join(tmpdir(), 'ctk-cl-004-'));
const lines = path => readFileSync(join(cwd, path), 'utf8').trimEnd().split('\n');
const sbcl = (file, ...args) => execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit',
  '--disable-debugger', '--script', join(import.meta.dirname, file), ...args],
  { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
const count = (groups, name) => groups[name] = (groups[name] ?? 0) + 1;
const sorted = map => Object.fromEntries(Object.entries(map).sort(([a,n],[b,m]) => m - n || a.localeCompare(b)));

try {
  execFileSync('tar', ['-xzf', archive, '--strip-components=1', '-C', cwd]);
  const files = readdirSync(cwd, { recursive: true }).filter(f => f.endsWith('.lsp')).sort();
  writeFileSync(join(cwd, 'files.txt'), files.join('\n') + '\n');
  writeFileSync(join(cwd, 'approved.txt'), [...approved].join('\n') + '\n');
  sbcl('02-register.lisp', resolve(coverage, 'scripts/registry.lisp'));
  const rows = lines('inventory.tsv').map(line => line.split('\t'));
  const bodies = lines('expressions.ndjson').map(line => JSON.parse(line));
  assert.equal(rows.length, baseline.registered);
  assert.equal(bodies.length, rows.length);
  assert.equal(new Set(rows.map(x => x[2])).size, rows.length);
  const helper = readFileSync(join(cwd, 'data-and-control-flow/catch.lsp'), 'utf8')
    .match(/^\(defun catch\.11-fn .*$/mi)[0] + '\n';
  // NOTNOT is the unmodified upstream definition. These four equality
  // helpers normalize generalized booleans. Our predicates produce T or NIL
  // directly. Keep expressions using the simplified harness separate.
  const auxiliary = readFileSync(join(cwd, 'auxiliary/ansi-aux.lsp'), 'utf8');
  const harness = new Map([['NOTNOT', auxiliary.match(/^\(defun notnot .*$/mi)[0]],
    ...['EQ', 'EQL', 'EQUAL', 'EQUALP'].map(op => [op + 'T', '(defun ' + op + 'T (x y) (' + op + ' x y))'])]);
  const states = {}, origins = {}, diagnostics = {}, statuses = {}, cues = {}, chapters = {};
  const dimensions = {}, helperNames = {}, isolated = {}, originalOnly = {};
  const ledger = ['name\tchapter\tstate\torigin\tfile\tstatus\tfirst_blocker\tclassification\thelper_names\tfeature_hints\tprovided_helpers'];
  const checked = new Set();
  for (const [i, [path, state, name]] of rows.entries()) {
    const [id, file, raw, printed, heads, oracle] = bodies[i];
    assert.equal(id, name);
    const chapter = path.split('/')[0];
    const original = raw && file.startsWith(chapter + '/');
    const source = original ? Buffer.from(raw, 'latin1').toString('utf8') : printed;
    const origin = original ? 'original' : file ? 'unverified-literal' : 'generated-or-unlocated';
    const group = chapters[chapter] ??= { total: 0, original: 0, checked: 0 };
    group.total++;
    if (original) group.original++;
    count(states, state);
    count(origins, origin);
    const calls = new Set(heads.split(' ').map(x => x.match(/^@call:(\w+):/)?.[1]));
    const provided = original ? [...harness.keys()].filter(x => calls.has(x)) : [];
    // A NOTNOT-MV wrapping exactly one supported predicate preserves
    // that predicate's sole truth value. Never apply this to arbitrary forms.
    const prelude = provided.map(x => harness.get(x));
    if (original && /^\s*\(notnot-mv\s+\((?:consp|atom|listp|endp|symbolp|integerp|numberp|tree-equal)\s/i.test(source)
        && (source.match(/notnot-mv/gi) ?? []).length === 1) {
      provided.push('NOTNOT-MV');
      prelude.push('(defun notnot-mv (x) (not (not x)))');
    }
    const specialized = provided.some(x => x !== 'NOTNOT');
    if (name === 'CATCH.11') {
      provided.push('CATCH.11-FN');
      prelude.push(helper);
    }
    let compiled, reason = '-', status = 'blocked';
    try {
      compiled = compileSource([...prelude, source].join('\n'));
    } catch (error) {
      reason = blocker(error);
      count(diagnostics, reason);
    }
    if (approved.has(name)) {
      assert.ok(original && state === 'pending' && compiled, name + ' reverted: ' + reason);
      const [marker, ...words] = oracle.split(' ');
      assert.equal(marker, 'checked');
      const vm = instantiate(compiled.program);
      const raw = vm.invoke('run', []);
      const actual = compiled.decode(raw, vm.mem0().dv).values.map(observe);
      assert.deepEqual(actual, words, name);
      checked.add(name);
      status = specialized ? 'verified-with-helper' : 'verified';
      // Reuse the registration walk for the offline HyperSpec index. Heads
      // describe syntax and may include branches not taken by this test.
      console.log('HEADS', JSON.stringify([name, status, heads.split(' ').filter(x => x && !x.startsWith('@'))]));
      group.checked++;
    } else if (compiled) {
      status = 'compiled';
      reason = original ? 'needs-review' : 'needs-original';
      console.log('REVIEW', name, origin);
    }
    const hints = features(heads);
    // Count a helper in a single body once, even when it appears repeatedly.
    const helpers = new Map();
    const defs = new Map();
    for (const token of heads.split(' ')) {
      const match = /^@(macro|call):([A-Z0-9%*._+\-<>=!?&~$^@]+):(\d+)$/.exec(token);
      if (!match) continue;
      const [, kind, helperName, arity] = match;
      helpers.set(helperName, kind);
      if (kind === 'call') defs.set(helperName, Number(arity));
    }
    let classification = status === 'compiled' ? 'comparison-gap' : status;
    if (!compiled) {
      for (const hint of hints) count(cues, hint);
      for (const key of helpers.keys()) count(helperNames, key);
      if (original) {
        for (const hint of hints) count(originalOnly, hint);
        if (hints.length === 1) count(isolated, hints[0]);
      }
      classification = reason.startsWith('reader:') ? 'reader' : 'language';
      if (hints.includes('harness')) {
        classification = 'harness-and-' + classification;
        // This experiment supplies signatures, never semantics. Its compiled
        // artifacts are discarded. A successful probe does not count as a pass.
        if (defs.size && original && reason.startsWith('call:')) {
          const stubs = [...defs].map(([fn, arity]) =>
            '(defun ' + fn + ' (' + Array.from({ length: arity }, (_, i) => 'A' + i).join(' ') + ') nil)');
          try {
            compileSource(stubs.join('\n') + '\n' + source);
            classification = 'harness-only-at-compile';
          } catch (error) {
            blocker(error);
          }
        }
      }
    }
    count(dimensions, classification);
    count(statuses, status);
    ledger.push([name, chapter, state, origin, original ? file : '-', status, reason, classification, [...helpers.keys()].sort().join(',') || '-', hints.join(',') || '-', provided.join(',') || '-'].join('\t'));
  }
  assert.deepEqual(checked, approved);
  assert.deepEqual(states, baseline.counts);
  for (const [name, group] of Object.entries(baseline.chapters)) assert.equal(chapters[name].total, group.registered);
  assert.equal(statuses.verified, 408);
  assert.equal(statuses['verified-with-helper'], 27);
  const summary = { revision: baseline.revision, registered: rows.length, states, origins, statuses,
    previous: old.size, classification: sorted(dimensions), helperNames: sorted(helperNames),
    originalBlockedHints: sorted(originalOnly), originalSingleHint: sorted(isolated), firstBlockers: sorted(diagnostics), blockedFeatureHints: sorted(cues), chapters };
  console.log('SUMMARY', JSON.stringify(summary));
  console.log('LEDGER-BEGIN\n' + ledger.join('\n') + '\nLEDGER-END');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
