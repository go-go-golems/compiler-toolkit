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
    if (mode.startsWith('flexi-files-')) {
      // Restrict the input data only. Upstream enumerates the Cartesian
      // product, performs every copy, compares the bytes and reports results.
      const [family, part] = mode.slice('flexi-files-'.length).split('-');
      const names = files.filter(name => name.startsWith(family + '_'));
      const n = names.length;
      assert(n > 0 && /^[a-z_]+$/.test(family));
      // Each upstream row contains every destination for one source. Keep
      // the three LF, CR and CRLF variants of one Unicode input encoding.
      // A single XJT row is the cheap probe for this selector.
      const sources = !part ? names : part === 'probe' ? names.slice(0, 1) :
        names.filter(name => name.replace(/^unicode_demo_/, '').replace(/_(crlf|cr|lf)/, '').replace('.txt', '') === part);
      if (part) assert.equal(sources.length, part === 'probe' ? 1 : 3);
      const selected = sources.map(s => JSON.stringify(s)).join(' ');
      let dots = 0;
      session.output(s => {
        process.stdout.write(s);
        dots += s.match(/\./g)?.length ?? 0;
      });
      const choose = `(let ((original (symbol-function 'create-test-combinations)))
        (unwind-protect
             (progn
               (setf (symbol-function 'create-test-combinations)
                     (lambda (&rest args)
                       (let ((pairs (apply original args)))
                         (unless (= (length pairs) ${n * n}) (error "unexpected pair count"))
                         (remove-if-not
                           (lambda (row) (member (car row) '(${selected}) :test #'string=)) pairs))))
               (compare-files))
          (setf (symbol-function 'create-test-combinations) original)))`;
      const result = show(`(in-package #:flexi-streams-test)
        (let ((*test-files* (list (find "${family}" *test-files* :key #'car :test #'string=))))
          ${part ? choose : '(compare-files)'})`);
      assert.deepEqual(result, ['T']);
      assert.equal(dots, sources.length * n * copies.length * directions.length);
      console.log();
      emit({ family, sources, destinations: n, compared: dots });
      return;
    }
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
