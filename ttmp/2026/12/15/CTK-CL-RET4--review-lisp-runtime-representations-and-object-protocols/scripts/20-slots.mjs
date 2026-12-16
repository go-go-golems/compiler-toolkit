// Gate test runs the same workload at check size. Only uu.sh supplies a commit.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Session } from '@go-go-golems/ctk-common-lisp';

const [, , revision, label] = process.argv;
const pilot = label?.endsWith('-pilot');
const now = revision ? () => performance.now() : () => 0;
const batch = 1 << 8; // Same one-byte sweep as CL-015. Pilot sizes the full run.
// ceil(slowest warm pilot / fastest warm pilot for each phase), r7493.
const sweeps = { publish: 4, construct: 18, revise: 4, 'read-many': 27, 'write-many': 29 };
const widths = [0, 1, 4, 8]; // Empty, singleton, standard record crossover, twice that.
const families = ['condition', 'standard'];

function source(family, width) {
  const condition = family === 'condition';
  const define = condition ? 'define-condition' : 'defclass';
  const make = condition ? 'make-condition' : 'make-instance';
  const locals = Array.from({ length: width }, (_, i) => `(f${i} :initarg :f${i})`);
  const field = width ? 'f' + (width - 1) : 'shared';
  const parent = `(${define} ret4-base ()
    ((shared :allocation :class :initform 1) ${locals.join(' ')}))`;
  const child = `(${define} ret4-child (ret4-base) ())`;
  const fresh = `(${make} 'ret4-child${width ? ' :' + field + ' 1' : ''})`;
  return `
    (defun publish (n) (dotimes (i n n) ${parent} ${child}))
    (defun fresh () ${fresh})
    (defun construct (n)
      (let ((sum 0)) (dotimes (i n sum) (when ${fresh} (incf sum)))))
    (defun read-many (n obj)
      (let ((sum 0)) (dotimes (i n sum) (incf sum (slot-value obj '${field})))))
    (defun write-many (n obj)
      (dotimes (i n (slot-value obj '${field})) (setf (slot-value obj '${field}) i)))
    (defun revise (n)
      (let ((sum 0)) (dotimes (i n sum)
        ${parent} (incf sum (slot-value ${fresh} '${field})))))`;
}

function study(family, width) {
  const s = new Session(), w = s.world, h = w.heap;
  const code = source(family, width);
  const signature = createHash('sha256').update(code).digest('hex');
  const rows = [];
  const roots = [];
  const release = h.roots(() => roots);
  // Count arena allocation even when compaction happened in the measured call.
  function measure(phase, round, count, perform) {
    const before = h.collect();
    const start = now();
    const checksum = perform();
    const elapsed = now() - start;
    const after = h.describe();
    const startGC = now();
    const live = h.collect();
    const collectMs = now() - startGC;
    const row = { revision, node: process.version, signature, family, width, phase, round, count, checksum,
      elapsed, collectMs, allocations: after.allocations - before.allocations,
      allocatedWords: after.usedWords - before.usedWords + after.reclaimedWords - before.reclaimedWords,
      collections: after.collections - before.collections,
      objects: live.objects - before.objects, liveWords: live.usedWords - before.usedWords,
      totalWords: live.usedWords, totalObjects: live.objects };
    if (round >= 0) rows.push(row);
  }
  try {
    s.evaluate(code, 'slots.lisp');
    const fn = name => w.intern(name.toUpperCase());
    const fresh = fn('fresh');
    const build = () => roots.push(s.machine.call(fresh, [])[0]);
    const run = (phase, round, count, obj) => {
      const entry = fn(phase), args = [h.integer(BigInt(count))];
      if (obj !== undefined) args.push(obj);
      measure(phase, round, count, () => {
        const [answer] = s.machine.call(entry, args);
        const value = Number(h.integerValue(answer));
        assert.equal(value, phase === 'write-many' ? count - 1 : count, phase);
        return value;
      });
    };
    run('publish', 0, 1);
    measure('first', 0, 1, build);
    run('read-many', 0, 1, roots[0]);
    // The first instance pays lazy costs. Keep a separate complete batch,
    // then drop every instance and verify the exact handle lifetimes.
    measure('hold', 0, batch, () => {
      for (let i = 0; i < batch; i++) build();
      return new Set(roots).size;
    });
    assert.equal(roots.length, batch + 1);
    assert.equal(new Set(roots).size, roots.length);
    for (const obj of roots) assert(h.alive(obj));
    const held = roots.slice();
    measure('release', 0, held.length, () => { roots.length = 0; return held.length; });
    for (const obj of held) assert(!h.alive(obj));
    const phases = ['publish', 'construct', 'revise', 'read-many', 'write-many'];
    for (const phase of phases) {
      const access = phase.endsWith('-many');
      if (access) build();
      // Revise before writing. Standard classes preserve the shared cell
      // through redefinition, even when no instance survives.
      if (revision) run(phase, -1, batch, roots[0]);
      // Three probe iterations separate the terminal write from the initial one.
      const count = !revision ? 3 : pilot ? batch : batch * sweeps[phase];
      // Five paired samples give a median robust to two atypical observations.
      const rounds = revision && !pilot ? 5 : 1;
      for (let round = 1; round <= rounds; round++) run(phase, round, count, roots[0]);
      roots.length = 0;
    }
  } finally {
    release();
    measure('close', 0, 1, () => { s.close(); return 1; });
  }
  for (const row of rows) console.log(JSON.stringify(row));
}

for (const width of widths) for (const family of families) study(family, width);
