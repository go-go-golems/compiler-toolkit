import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CompiledFile, Session, printer } from '../src/index.ts';
import { frame, unframe } from '../src/world/artifact.ts';
import { fileFormat } from '../src/world/unit-wire.ts';
import { vector } from '../src/world/wire.ts';

test('decoded units lower relocated Core, retaining implicit NIL, paths, symbols and late package creation', t => {
  const compiler = new Session();
  const file = compiler.compile(`
    (defpackage #:portable (:use #:common-lisp))
    (in-package #:portable)
    (defun (setf slot) (new place) (setf (car place) new))
    (defun run (x)
      (let ((box (list nil)))
        (setf (slot box) x)
        (values (tagbody begin (go end) end) (car box) (namestring #P"foo/β.lisp")
                (eq '#:foo '#:foo)))) (run 41)`, 'β.lisp');
  const out = file.encode();
  compiler.close();
  const unit = CompiledFile.decode(out);
  assert.deepEqual(unit.describe(), file.describe());
  assert.match(unit.help().summary, /β\.lisp/);
  assert.throws(() => CompiledFile.decode(out, { maxItems: 1 }), /item limit/);
  out.fill(0);
  const session = new Session();
  t.after(() => session.close());
  const p = printer(session.world);
  assert.deepEqual(session.load(unit).map(x => p.print(x)), ['NIL', '41', '"foo/β.lisp"', 'NIL']);
});

test('well-framed corrupt units fail before a preceding initializer can run', t => {
  const session = new Session();
  t.after(() => session.close());
  const bytes = session.compile('(load-time-value (error "too early")) (load-time-value (+ 2 3)) 42').encode();
  function reject(change: (header: unknown[], lits: unknown[][], units: unknown[][]) => void, reason: RegExp) {
    const header = vector(unframe(fileFormat, bytes));
    change(header, vector(header[5]) as unknown[][], vector(header[6]) as unknown[][]);
    assert.throws(() => session.load(CompiledFile.decode(frame(fileFormat, header))), reason);
  }
  reject(h => { h[0] = 'future'; }, /revision/);
  reject(h => { h[1] = ['missing']; }, /feature/);
  reject(h => { h[3] = 0; }, /record/);
  reject((_h, _l, u) => { u.reverse(); }, /before creation/);
  reject((_h, _l, u) => { u[2][0] = u[0][0]; }, /destination/);
  reject((_h, _l, u) => { u[4][1] = []; }, /record/);
  reject((_h, _l, u) => { u[4][0] = 1e20; }, /index/);
  reject((_h, _l, u) => { u[4][0] = 999999; }, /slot/);
  for (const [record, problem] of [
    [['component', 0, 0], /ratio/], [['integer', '-0'], /integer/],
    [['ratio', '2', '4'], /ratio/], [['float', 'double', '7ff0000000000000'], /float/],
    [['float', 'single', '0000000000000001'], /float/], [['bit-vector', '12'], /bit/],
    [['character', '\ud800'], /text/], [['setter', 0], /symbol/],
    [['array', [0]], /rank/], [['pair', [1, 2, 3]], /record/],
    [['complex', 0, 0], /complex/], [['__proto__', []], /literal record/],
  ] as const) reject((_h, lits) => { lits[0] = [...record]; }, problem);
});
