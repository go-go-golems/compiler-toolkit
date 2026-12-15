import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bytecodeCompiler, Heap, printer, reader, Session, World } from '../src/index.ts';

function fixture() {
  return new World(new Heap({ stress: true, verify: true }));
}

test('a weak symbol reference does not keep a cycle through a definition alive', () => {
  const w = fixture(), h = w.heap, before = w.describe();
  const name = w.uninterned('TEMP'), root = w.retain(name);
  const payload = h.cons(name, w.nil);
  w.symbol(name).macro.set(payload);
  const weak = w.retain(h.allocate('weak', [name]));
  h.collect();
  assert.equal(w.symbol(h.get(weak.get(), 0)).macro.get(), payload);
  root.release();
  h.collect();
  assert.equal(h.get(weak.get(), 0), w.nil);
  assert.equal(h.alive(payload), false);
  assert.deepEqual(w.describe(), before);
  weak.release();
});

test('the last present package entry controls an imported definition, including after home removal', () => {
  const w = fixture(), h = w.heap;
  const a = w.makePackage('A'), b = w.makePackage('B').use(a);
  const before = w.describe(), key = w.uninterned('X'), ref = w.retain(key);
  const record = w.symbol(key);
  record.plist.set(h.cons(key, w.nil));
  a.import(key).export(key);
  b.export(key).import(key).export(key);
  ref.release();
  assert(a.unintern(key));
  const box = h.allocate('weak', [key]), weak = w.retain(box);
  h.collect();
  assert.equal(h.get(box, 0), b.find('X'));
  assert.equal(w.symbol(key).home, undefined);
  assert.equal(h.get(record.plist.get(), 0), key);
  record.function.set(h.string('first'));
  b.shadowingImport(w.uninterned('X'));
  h.collect();
  assert.equal(h.get(box, 0), w.nil);
  weak.release();
  assert(b.unintern(b.find('X')!));
  h.collect();
  assert.deepEqual(w.describe(), before);
});

test('an accessor and its SETF identity own one another only while reachable', () => {
  const w = fixture(), h = w.heap, before = w.describe();
  const name = w.uninterned('READ-SCORE'), setter = w.setter(name);
  const root = w.retain(setter);
  w.symbol(setter).function.set(h.string('write'));
  h.collect();
  assert.equal(w.symbol(setter).accessor, name);
  assert.equal(w.setter(name), setter);
  w.current.import(name);
  root.release();
  h.collect();
  assert.equal(h.text(w.symbol(w.setter(name)).function.get()), 'write');
  assert(w.current.unintern(name));
  h.collect();
  assert.deepEqual(w.describe(), before);
});

test('reader lifetime spans delayed compilation of generated binding names', () => {
  const w = fixture(), input = reader(w, '(let ((x 7)) (incf x))');
  const graph = bytecodeCompiler(w, input.read()!);
  const names = graph.get('resolved').bindings.map(b => b.name);
  const labels = names.map(name => w.symbol(name).name);
  assert(names.some(name => !w.symbol(name).home));
  w.heap.collect();
  assert.deepEqual(graph.get('bytecode').bindings.map(b => w.symbol(b.name).name), labels);
  input.close();
  w.heap.collect();
  assert.equal(w.describe().withoutHome, 0);
});

test('a saved closure owns the names that its instructions read and write', () => {
  const w = fixture(), s = new Session(w);
  const run = (source: string) => s.evaluate(source).map(v => printer(w).print(v));
  run("(defparameter *saved* (lambda (n) (setq #1=#:private n) #1#))");
  w.heap.collect();
  assert.deepEqual(run('(funcall *saved* 37)'), ['37']);
  const count = w.describe().withoutHome;
  run('(setq *saved* nil)');
  w.heap.collect();
  assert(w.describe().withoutHome < count);
  s.close();
});

test('membership changes publish existing definitions without advancing their versions', () => {
  const w = fixture(), h = w.heap, name = w.uninterned('LOCAL'), ref = w.retain(name);
  const cell = w.symbol(name).compilerMacro;
  const first = h.string('A');
  cell.set(first);
  const version = cell.version;
  for (const pkg of [w.current, w.makePackage('OTHER')]) {
    pkg.import(name);
    h.collect();
    assert.equal(h.text(cell.get()), 'A');
    assert(pkg.unintern(name));
    h.collect();
    assert.equal(h.text(cell.get()), 'A');
    assert.equal(cell.version, version);
  }
  w.current.import(name);
  ref.release();
  cell.clear();
  h.collect();
  assert(!h.alive(first));
  cell.set(h.string('B'));
  h.collect();
  assert.equal(h.text(cell.get()), 'B');
  assert.equal(cell.version, version + 2);
});

test('advancing the reader retires the previous private input and its generated names', () => {
  const w = fixture(), h = w.heap;
  const input = reader(w, '(let ((#1=#:v 7)) (incf #1#)) #:current');
  const graph = bytecodeCompiler(w, input.read()!);
  const bindings = graph.get('bytecode').bindings;
  assert(bindings.length > 1);
  const refs = bindings.map(b => w.retain(h.allocate('weak', [b.name])));
  h.collect();
  assert.deepEqual(refs.map(ref => h.get(ref.get(), 0)), bindings.map(b => b.name));
  const current = input.read()!.value;
  h.collect();
  assert.equal(w.symbol(current).name, 'CURRENT');
  for (const ref of refs) {
    assert.equal(h.get(ref.get(), 0), w.nil);
    ref.release();
  }
  input.close();
  h.collect();
  assert.equal(w.describe().withoutHome, 0);
});
