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
    [['pathname', [false,null,null,null,['key','UP'],null,null]], /pathname/],
    [['pathname', [true,null,null,null,null,null,null]], /pathname/],
    [['complex', 0, 0], /complex/], [['__proto__', []], /literal record/],
  ] as const) reject((_h, lits) => { lits[0] = [...record]; }, problem);
});

test('resource limits include compact records whose decoded storage exceeds the wire item count', t => {
  const s = new Session();
  t.after(() => s.close());
  const bytes = s.compile('"x"').encode();
  const header = vector(unframe(fileFormat, bytes));
  const literals = vector(header[5]);
  const maxItems = bytes.length;
  for (const [kind, value] of [['string','a'], ['bit-vector','0'], ['integer','e']]) {
    literals[0] = [kind, value.repeat(maxItems * 16)];
    assert.throws(() => CompiledFile.decode(frame(fileFormat, header), { maxItems }), /work limit/);
  }
});

test('compiled named aggregates refer to the providing world instead of copying its object graph', t => {
  const compiler = new Session(), target = new Session();
  t.after(() => { compiler.close(); target.close(); });
  const library = compiler.compile(`
    (defconstant +index+ (make-hash-table))
    (defconstant +rows+ (list +index+))
    (defconstant +name+ "entry")`);
  const client = compiler.compile(`(defun values-from-lib ()
    (values +index+ +rows+ +name+))`);
  target.load(CompiledFile.decode(library.encode()));
  target.load(CompiledFile.decode(client.encode()));
  assert.deepEqual(target.evaluate(`(multiple-value-bind (table rows name) (values-from-lib)
    (values (eq table +index+) (eq rows +rows+) (eq (car rows) table) (eq name +name+)))`),
  Array(4).fill(target.world.t));
});
