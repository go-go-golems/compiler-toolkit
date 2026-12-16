import assert from 'node:assert/strict';
import test from 'node:test';
import { arrayInfo, makeArray, rowMajorRef, rowMajorSet, setFillPointer } from '../src/world/arrays.ts';
import { fromCore, verifyBytecode } from '../src/world/bytecode.ts';
import type { FormGraph } from '../src/world/backend.ts';
import { Heap } from '../src/world/heap.ts';
import type { Word } from '../src/world/heap.ts';
import { reader } from '../src/world/reader.ts';
import { compileForm } from '../src/world/resolve.ts';
import { CompiledFile, UnitBuilder } from '../src/world/unit.ts';
import { World } from '../src/world/world.ts';

const stress = () => new World(new Heap({ stress: true, verify: true }));

function literal(value: Word) {
  return fromCore({ bindings: [], lambdas: [{
    params: { required: [], optional: [], aux: [], allowOtherKeys: false }, captures: [],
    body: { tag: 'literal', value, context: 'all', span: { file: 'unit.lisp', start: 0, end: 1 } },
  }] });
}

function value(graph: FormGraph): Word {
  const body = graph.get('core').lambdas[0].body;
  assert(body.tag === 'literal');
  return body.value;
}

test('a file snapshots aliases and cycles across units, with independent mutable literals per load', () => {
  const source = stress(), h = source.heap;
  const builder = new UnitBuilder(source, 'circles.lisp');
  h.scope(keep => {
    const text = keep(h.string('a🦉')), bits = keep(h.bits('1001'));
    const pair = keep(h.cons(text, source.nil));
    const v = h.allocate('vector', [pair, pair, bits, text, source.nil, source.t, 0n, h.character('🦉')]);
    h.set(pair, 1, v);
    const graph = literal(v);
    builder.add(graph);
    graph.get('core').lambdas.length = 0;
    h.set(text, 0, h.character('x')).set(v, 0, source.nil);
    builder.add(literal(pair));
  });
  assert.equal(h.collect().objects, 0);
  const file = builder.finish();
  file.describe().units = 0;
  assert.equal(file.describe().units, 2);
  assert.match(file.help().summary, /circles\.lisp/);

  const first = stress();
  const handles = new Set<Word>();
  for (const target of [first, first, stress()]) {
    const th = target.heap;
    const roots: Word[] = [];
    file.instantiate(target, graph => {
      th.collect();
      const root = value(graph);
      if (!roots.length) {
        assert(!handles.has(root));
        handles.add(root);
        const [p, q, bits, text, nil, t, zero, owl] = Array.from({ length: 8 }, (_, i) => th.get(root, i));
        assert.equal(p, q);
        assert.equal(th.get(p, 0), text);
        assert.equal(th.get(p, 1), root);
        assert.equal(th.text(text), 'a🦉');
        assert.equal(th.kind(bits), 'bit-vector');
        assert.deepEqual([0, 1, 2, 3].map(i => th.get(bits, i)), [2n, 0n, 0n, 2n]);
        assert.deepEqual([nil, t, zero, owl], [target.nil, target.t, 0n, th.character('🦉')]);
        th.set(text, 0, owl);
      } else {
        assert.equal(root, th.get(roots[0], 0));
        assert.equal(th.text(th.get(root, 0)), '🦉🦉');
      }
      graph.get('core').lambdas.length = 0;
      roots.push(root);
    });
    assert.equal(roots.length, 2);
    assert.equal(th.collect().objects, 0);
  }
});

test('late package creation, fresh symbols and canonical SETF names link per instantiation', () => {
  const source = stress(), builder = new UnitBuilder(source, 'names.lisp');
  const a = source.uninterned('NAME'), b = source.uninterned('NAME');
  const x = source.makePackage('P').intern('NAME');
  builder.add(literal(a));
  builder.add(literal(source.heap.allocate('vector', [
    a, b, x, source.intern('NAME'), source.keyword('NAME'), source.setter(x), source.setter(a),
  ])));
  const file = builder.finish();
  const target = stress();
  const names: Word[] = [];
  assert.throws(() => file.instantiate(target, () => {}), /unknown package/);
  assert.equal(target.heap.collect().objects, 0);
  for (let load = 0; load < 2; load++) {
    let fresh: Word | undefined;
    file.instantiate(target, graph => {
      const root = value(graph);
      if (fresh === undefined) {
        fresh = root;
        names.push(fresh);
        assert.notEqual(fresh, a);
        assert.equal(target.symbol(fresh).home, undefined);
        if (!load) target.makePackage('P');
        return;
      }
      const get = (i: number) => target.heap.get(root, i);
      assert.equal(get(0), fresh);
      assert.notEqual(get(1), fresh);
      assert.equal(target.symbol(get(1)).name, 'NAME');
      assert.equal(get(2), target.package('P').intern('NAME'));
      assert.equal(get(3), target.intern('NAME'));
      assert.equal(get(4), target.keyword('NAME'));
      assert.equal(get(5), target.setter(get(2)));
      assert.equal(get(6), target.setter(fresh));
    });
  }
  assert.equal(new Set(names).size, 2);
});

test('numeric components retain aliases across units even when a bignum precedes its ratio', () => {
  const source = stress(), h = source.heap;
  const builder = new UnitBuilder(source, 'numbers.lisp');
  const n = -(1n << 128n), d = (1n << 127n) + 1n;
  h.scope(keep => {
    const ratio = keep(h.ratio(n, d)), num = h.get(ratio, 0), den = h.get(ratio, 1);
    const exact = keep(h.complex(ratio, den));
    const single = keep(h.float(-0, 'single')), wide = keep(h.float(Number.MIN_VALUE, 'double'));
    const floating = keep(h.complex(single, single));
    builder.add(literal(num));
    const prefix = builder.finish();
    builder.add(literal(h.allocate('vector', [exact, ratio, den, floating, single, wide])));
    const independent = stress();
    prefix.instantiate(independent, c => assert.equal(independent.heap.integerValue(value(c)), n));
    assert.equal(prefix.describe().units, 1);
  });
  assert.equal(h.collect().objects, 0);
  const target = stress(), th = target.heap;
  let numerator: Word | undefined;
  CompiledFile.decode(builder.finish().encode()).instantiate(target, graph => {
    const root = value(graph);
    if (numerator === undefined) { numerator = root; return; }
    const [exact, ratio, den, floating, single, wide] = Array.from({ length: 6 }, (_, i) => th.get(root, i));
    assert.equal(th.get(exact, 0), ratio);
    assert.equal(th.get(exact, 1), den);
    assert.equal(th.get(ratio, 0), numerator);
    assert.equal(th.get(ratio, 1), den);
    assert.equal(th.integerValue(numerator), n);
    assert.equal(th.integerValue(den), d);
    assert.equal(th.get(floating, 0), single);
    assert.equal(th.get(floating, 1), single);
    assert.equal(th.floatFormat(single), 'single');
    assert.equal(th.floatValue(single), -0);
    assert.equal(th.floatFormat(wide), 'double');
    assert.equal(th.floatValue(wide), Number.MIN_VALUE);
  });
});

function parse(world: World, source: string) {
  const input = reader(world, source, 'code.lisp');
  try { return compileForm(world, input.read()!); }
  finally { input.close(); }
}

test('relocated Core agrees with fresh resolution, including lexical IDs and global assignment targets', () => {
  const source = stress(), builder = new UnitBuilder(source, 'code.lisp');
  const forms = [
    '(defparameter *g* :start)',
    '(defun f (x &optional (y x got) &key ((:amount z) y) &aux (w z)) ' +
      '(let ((a *g*)) (setq x w *g* a) (if got (lambda () x) (values z a))))',
    '(block done (tagbody start (go end) end (return-from done (f 10))))',
    "(catch 'key (unwind-protect (throw 'key (values :a :b)) (setq *g* nil)))",
    "(multiple-value-bind (a b) (values 1 2) (multiple-value-prog1 (multiple-value-call #'list (values a b)) a))",
  ];
  for (const form of forms) builder.add(fromCore(parse(source, form)));
  const target = stress();
  let index = 0;
  builder.finish().instantiate(target, graph => {
    assert.deepEqual(graph.get('core'), parse(target, forms[index++]));
    verifyBytecode(graph.get('bytecode'));
    assert.equal(graph.runs('bytecode'), 0);
  });
  assert.equal(index, forms.length);
});

test('interrupted loads release pending shells, completed graphs and callback roots', () => {
  const source = stress(), builder = new UnitBuilder(source, 'interrupted.lisp');
  builder.add(literal(source.heap.cons(source.heap.string('x'), source.nil)));
  const file = builder.finish();
  // Exactly one two-field pair plus its header fits. The referenced string cannot fit.
  const small = new World(new Heap({ maxWords: 3, stress: true, verify: true }));
  assert.throws(() => file.instantiate(small, () => assert.fail('incomplete graph')), /heap word limit/);
  assert.equal(small.heap.collect().objects, 0);

  const target = stress();
  assert.throws(() => file.instantiate(target, graph => {
    target.heap.collect();
    assert.equal(target.heap.text(target.heap.get(value(graph), 0)), 'x');
    throw Error('interrupted visit');
  }), /interrupted visit/);
  assert.equal(target.heap.collect().objects, 0);
  const keep: ReturnType<World['retain']>[] = [];
  file.instantiate(target, graph => { keep.push(target.retain(value(graph))); });
  assert.equal(target.heap.collect().objects, 2);
  assert.equal(target.heap.text(target.heap.get(keep[0].get(), 0)), 'x');
  keep[0].release();
  assert.equal(target.heap.collect().objects, 0);
});

test('the file boundary rejects stale analysis and machine-local objects', () => {
  const source = stress();
  const invalid = literal(source.nil);
  invalid.get('core').lambdas[0].captures = [0];
  assert.throws(() => new UnitBuilder(source, 'stale').add(invalid), /stale capture plan/);
  const closure = source.heap.allocate('closure', [0n]);
  const graph = source.heap.allocate('vector', [closure]);
  assert.throws(() => new UnitBuilder(source, 'code').add(literal(graph)), /cannot save closure literal/);
});

test('a list with one cons per unsigned 16-bit value loads without recursive descent or slot truncation', () => {
  const source = new World(), target = new World();
  const builder = new UnitBuilder(source, 'spine.lisp');
  const count = 1 << 16;
  let list: Word = source.nil;
  for (let i = count; i--;) list = source.heap.cons(source.heap.integer(BigInt(i)), list);
  builder.add(literal(list));
  assert.equal(source.heap.collect().objects, 0);
  const file = CompiledFile.decode(builder.finish().encode());
  assert.equal(file.describe().literals, 2 * count + 1); // conses, distinct fixnums, NIL
  file.instantiate(target, graph => {
    const h = target.heap;
    assert.equal(h.collect().objects, count);
    let cursor = value(graph);
    for (let i = 0; i < count; i++) {
      assert.equal(h.integerValue(h.get(cursor, 0)), BigInt(i));
      cursor = h.get(cursor, 1);
    }
    assert.equal(cursor, target.nil);
  });
  assert.equal(target.heap.collect().objects, 0);
});

test('linking diagnoses inherited or imported collisions until the target establishes the source shadow', () => {
  const source = stress(), builder = new UnitBuilder(source, 'shadows.lisp');
  source.current.shadow('CAR');
  builder.add(literal(source.intern('CAR')));
  const file = builder.finish();
  for (const relation of ['inherited', 'imported']) {
    const target = stress();
    if (relation === 'imported') target.current.import(target.cl('CAR'));
    assert.throws(() => file.instantiate(target, () => assert.fail('incorrect home')),
      /symbol home mismatch for COMMON-LISP-USER::CAR/);
    if (relation === 'imported') target.current.unintern(target.cl('CAR'));
    target.current.shadow('CAR');
    file.instantiate(target, graph => {
      assert.equal(value(graph), target.intern('CAR'));
      assert.notEqual(value(graph), target.cl('CAR'));
    });
  }
});

test('array literal shells preserve displacement identity and inactive cycles across unit visits and separate loads', () => {
  const initial = stress(), h = initial.heap;
  const builder = new UnitBuilder(initial, 'views.lisp');
  h.scope(keep => {
    const base = keep(makeArray(initial, [2, 3], 'T', { adjustable: true }));
    const window = keep(makeArray(initial, [4], 'T', { displacedTo: base, offset: 1, fillPointer: 1 }));
    const inner = keep(makeArray(initial, [2], 'T', { displacedTo: window, offset: 2 }));
    rowMajorSet(h, window, 0, h.string('kept'));
    rowMajorSet(h, window, 3, inner);
    builder.add(literal(inner));
    builder.add(literal(window));
    builder.add(literal(base));
    rowMajorSet(h, window, 0, initial.nil);
  });
  assert.equal(h.collect().objects, 0);
  const file = CompiledFile.decode(builder.finish().encode()), target = stress(), th = target.heap;
  const retained = new Set<Word>();
  const detach = th.roots(() => retained);
  try {
    for (const destination of [target, target, stress()]) {
      const heap = destination.heap, loaded: Word[] = [];
      file.instantiate(destination, graph => {
        heap.collect();
        const word = value(graph);
        assert(!retained.has(word));
        if (destination === target) retained.add(word);
        loaded.push(word);
        if (loaded.length !== 3) return;
        const [inner, window, base] = loaded;
        assert.equal(arrayInfo(heap, inner)?.displacedTo, window);
        assert.equal(arrayInfo(heap, window)?.displacedTo, base);
        assert.equal(arrayInfo(heap, base)?.adjustable, true);
        assert.equal(arrayInfo(heap, window)?.fillPointer, 1);
        assert.equal(heap.text(rowMajorRef(heap, base, 1)), 'kept');
        setFillPointer(heap, window, 4);
        assert.equal(rowMajorRef(heap, inner, 1), inner);
        rowMajorSet(heap, inner, 0, destination.t);
        assert.equal(rowMajorRef(heap, base, 3), destination.t);
      });
      assert.equal(loaded.length, 3);
    }
  } finally { detach(); }
  assert.equal(th.collect().objects, 0);
});

test('the linked code and Core use one literal graph and fresh mutable templates per load', () => {
  const first = stress(), builder = new UnitBuilder(first, 'linked.lisp');
  builder.add(literal(first.heap.string('portable')));
  const file = builder.finish();
  first.heap.collect();
  const w = stress();
  for (let i = 0; i < 2; i++) file.instantiate(w, graph => {
    const program = graph.get('bytecode');
    const string = value(graph);
    assert.equal(w.heap.text(string), 'portable');
    assert.equal(program.literals[0], string);
    assert(program.functions[0].instructions.length);
    program.literals.length = 0;
    program.functions[0].instructions.length = 0;
    graph.get('core').lambdas.length = 0;
    w.heap.set(string, 0, w.heap.character('x'));
  });
});
