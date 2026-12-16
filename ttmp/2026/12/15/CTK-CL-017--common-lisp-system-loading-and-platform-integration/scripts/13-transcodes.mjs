import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './20-fixture.mjs';
import { grayPort } from './12-gray-port.mjs';

const [, , , mode, commit] = process.argv;
const measured = mode === 'measure';
const clock = () => measured ? performance.now() : 0;
const emit = row => console.log(JSON.stringify(row));
const directions = [[':input', ':output'], [':io', ':output'], [':input', ':io'], [':io', ':io']];
const copies = ['copy-stream', 'copy-stream*'];
const start = clock();

fixture(['trivial-gray-streams', 'flexi-streams'], (world, dir) => {
  grayPort(dir);
  const files = readdirSync(join(dir, 'flexi-streams', 'test')).filter(x => x.endsWith('.txt')).sort();
  assert.equal(files.length, 51);
  world(({ app, session, show }) => {
    session.output(() => {});
    app.load('flexi-streams-test');
    // Each family has triples of LF, CR and CRLF. Rotate by the size of a
    // triple plus one to change both encoding (when possible) and newline.
    show(`(in-package #:flexi-streams-test)
      (defparameter *transit*
        (loop for (file names) in *test-files*
              for group = (create-test-combinations file names t)
              for n = (length group)
              nconc (loop for from in group for i from 0
                          collect (list file n from (nth (mod (+ i 4) n) group)))))
      (defun ct-transit (index copy direction-in direction-out)
        (destructuring-bind (family n (source a) (target b)) (nth index *transit*)
          (let ((*copy-function* copy) (out #P"/cache/transit.bin"))
            (copy-file (merge-pathnames source *this-file*) a out b direction-out direction-in)
            (values family n source target (file-equal out (merge-pathnames target *this-file*))))))`);
    assert.deepEqual(show('(length *transit*)'), [String(files.length)]);
    emit({ mode, commit, node: process.version, arch: process.arch, ...(measured && { setupMs: clock() - start }) });
    const rows = [];
    const count = mode === 'probe' ? 1 : files.length;
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < copies.length; j++) {
        const which = (i + j) % copies.length;
        const copy = copies[which];
        const [input, output] = directions[(i + which) % directions.length];
        const begin = clock();
        const [group, n, source, target, equal] = show(`(ct-transit ${i} #'${copy} ${input} ${output})`);
        const elapsed = clock() - begin;
        const row = {
          family: JSON.parse(group), from: JSON.parse(source), to: JSON.parse(target),
          copy, input, output, represented: Number(n) * directions.length,
          ...(measured && { ms: elapsed }),
        };
        emit(row);
        assert.notEqual(row.from, row.to);
        assert.equal(equal, 'T');
        rows.push(row);
      }
    }
    if (mode === 'probe') return;
    for (const copy of copies) {
      const cases = rows.filter(r => r.copy === copy);
      assert.equal(new Set(cases.map(r => r.input + '/' + r.output)).size, directions.length);
      assert.deepEqual(cases.map(r => r.from).sort(), files);
      assert.deepEqual(cases.map(r => r.to).sort(), files);
    }
    const represented = rows.reduce((sum, r) => sum + r.represented, 0);
    assert.equal(represented, 3672);
    emit({ tested: rows.length, represented, ...(measured && {
      sampleMs: rows.reduce((sum, r) => sum + r.ms, 0),
      estimateMs: rows.reduce((sum, r) => sum + r.ms * r.represented, 0),
    }) });
  });
});
