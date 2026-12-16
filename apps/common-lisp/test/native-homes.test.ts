import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Session, World, bytecodeCompiler, native, printer, reader } from '../src/index.ts';
import { header } from '../src/world/native-abi.ts';
import { web } from './native-web.ts';

const cleanup = `(let ((base 40) (debugger-only 17))
  (let ((watch (lambda () base)))
    (let ((x 1) (y 4))
      (setq x y)
      (setq base (+ base x)))
    (multiple-value-bind (seen result)
        (catch :done
          (unwind-protect
              (let ((x 5) (y 6))
                (setq y (+ y x))
                (throw :done (values (funcall watch) y)))
            (let ((x 7) (y 8))
              (setq base (+ x y (funcall watch))))))
      (values seen result (funcall watch)))))`;

test('sibling scopes can reuse homes across services while captures and debugger slots stay distinct', () => {
  const w = new World(), input = reader(w, cleanup);
  try {
    const graph = native(web).extend(bytecodeCompiler(w, input.read()!), w);
    const { functions } = graph.get('sites');
    assert.ok(functions.some(fn => new Set(fn.layout.locals.values()).size < fn.layout.locals.size));
    for (const { points, layout } of functions) {
      const fixed = new Set<number>();
      for (let i = 0; i < header.size; i++) fixed.add(i);
      for (const offset of [...layout.args.values(), ...layout.functions.values()]) {
        fixed.add(offset);
        fixed.add(offset + 1);
      }
      for (const { offset, capacity } of layout.packets)
        for (let i = 0; i <= capacity; i++) fixed.add(offset + i);
      for (const p of points.values()) {
        const taken = new Set(fixed);
        for (const id of p.active) {
          const offset = layout.locals.get(id)!;
          assert.ok(offset >= 0 && offset + 1 < layout.words);
          for (const i of [offset, offset + 1]) {
            assert.ok(!taken.has(i), 'overlap at PC ' + p.pc);
            taken.add(i);
          }
        }
        // Projection by physical lane is safe only while the same identity
        // occupies that lane throughout an uninterrupted native region.
        if (p.effect !== 'service') for (const to of p.normal)
          assert.deepEqual(points.get(to)!.active.slice(0, p.active.length), p.active);
      }
    }
    const { points, layout } = functions[0];
    const hidden = [...points.values()].find(p => p.active.length >= 2 && p.active.some(id => !p.live.includes(id)))!;
    const x = hidden.active.find(id => !hidden.live.includes(id))!;
    const y = hidden.active.find(id => id !== x)!;
    (layout.locals as Map<number, number>).set(y, layout.locals.get(x)!);
    assert.throws(() => graph.get('mid'), /inconsistent native frame layout/);
  } finally { input.close(); }
});

test('mutating a captured cell through cleanup preserves the pending result and later observer', () => {
  const heap = new Heap({ stress: true, verify: true });
  const s = new Session(new World(heap));
  try {
    const out = printer(s.world);
    const backend = native(web).observe(() => heap.collect());
    assert.deepEqual(s.use(backend).evaluate(cleanup).map(w => out.print(w)), ['44', '11', '59']);
    heap.verify();
  } finally { s.close(); }
});

test('transformed bytecode can reuse one identity at a different depth after leaving a scope', () => {
  const w = new World(), input = reader(w, `(progn
    (let ((a 1) (b 2)) (+ a b))
    (let ((c 3) (d 4)) (+ c d))
    (let ((e 20) (f 22)) (+ e f)))`);
  try {
    const graph = native(web).extend(bytecodeCompiler(w, input.read()!), w);
    const code = graph.get('bytecode').functions[0].instructions;
    // Turn three disjoint pairs into {a,b}, {c,a}, {b,c}. The program
    // remains valid. The three identities conflict pairwise despite depth 2.
    const [[a, b], [c, d], [e, f]] = code.flatMap(op => op.op === 'bind' ? [op.ids] : []);
    const rename = new Map([[d, a], [e, b], [f, c]]);
    for (const op of code) {
      if (op.op === 'bind') op.ids = op.ids.map(id => rename.get(id) ?? id);
      if (op.op === 'read') op.id = rename.get(op.id) ?? op.id;
    }
    const { layout, points } = graph.get('sites').functions[0];
    assert.equal(Math.max(...[...points.values()].map(p => p.active.length)), 2);
    assert.equal(new Set([a, b, c].map(id => layout.locals.get(id))).size, 3);
    graph.get('mid');
  } finally { input.close(); }
});
