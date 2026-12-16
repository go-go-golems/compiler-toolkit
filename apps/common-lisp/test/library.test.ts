import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Session, Heap, World, printer, type Word } from '../src/index.ts';
import { embedLibrary } from '../scripts/embed-library.ts';
import { KernelSession } from '../src/world/session.ts';
import { prepareLibrary, type LibraryModule } from '../src/world/library.ts';
import { sources } from '../src/world/library-sources.ts';

function output(s: KernelSession) {
  const show = printer(s.world);
  return (words: readonly Word[]) => words.map(word => show.print(word));
}

test('every shipped Lisp source is the input of its own generated module', () => {
  assert.equal(readFileSync(new URL('../src/world/library-sources.ts', import.meta.url), 'utf8'), embedLibrary());
  assert.deepEqual(sources.flatMap(m => m.functions).sort(), [
    'LAST', 'BUTLAST', 'NBUTLAST', 'TAILP', 'LDIFF', 'REVAPPEND', 'NRECONC', 'COPY-ALIST', 'PAIRLIS',
    'SUBST', 'SUBST-IF', 'SUBST-IF-NOT', 'NSUBST', 'NSUBST-IF', 'NSUBST-IF-NOT', 'SUBLIS', 'NSUBLIS',
    'MAKE-RANDOM-STATE', 'RANDOM', 'RANDOM-STATE-P',
  ].sort());
});

test('prepared units link real Lisp functions into independent worlds before first use', t => {
  const a = new Session(), b = new Session(new World(new Heap({ stress: true, verify: true })));
  t.after(() => { a.close(); b.close(); });
  const show = output(a), view = output(b);
  const description = a.describe();
  assert.deepEqual(description.library.map(m => m.name), ['package', 'lists', 'trees', 'random']);
  for (const s of [a, b]) {
    for (const module of description.library) {
      for (const name of module.functions) {
        const symbol = s.world.symbol(s.world.cl(name));
        assert.equal(symbol.function.bound, true, name);
        assert.equal(symbol.macro.bound, false, name);
      }
    }
    s.world.heap.collect();
    assert.deepEqual(output(s)(s.evaluate(`
      (values (package-name *package*) (find-symbol "SPLIT-TAIL")
              (compiled-function-p #'last) (last '(a b . c))
              (subst 'yes 'no '(no . (no))))`)), ['"COMMON-LISP-USER"', 'NIL', 'T', '(B . C)', '(YES YES)']);
  }
  description.library[1].functions.length = 0;
  assert.ok(a.describe().library[1].functions.includes('LAST'));
  const client = a.compile('(defun suffix (xs) (last xs)) (suffix (list 1 2))');
  assert.deepEqual(show(a.load(client)), ['(2)']);
  assert.deepEqual(view(b.load(client)), ['(2)']);
  // Change the implementation helper in just one of the two worlds.
  assert.deepEqual(show(a.evaluate(`
    (defun ctk.library::split-tail (xs n) (declare (ignore n)) xs)
    (suffix '(a b c))`)), ['(A B C)']);
  b.world.heap.collect();
  assert.deepEqual(view(b.evaluate("(suffix '(a b c))")), ['(C)']);
});

test('the machine that prepares a library can use earlier macros and then be discarded', () => {
  const source = (name: string, text: string, requires: string[] = []): LibraryModule =>
    ({ name, requires, functions: [], macros: [], file: name + '.lisp', text, sha256: '' });
  const first = source('one', '(defun form (x) (list (quote 1+) x)) (defmacro step-it (x) (form x))');
  const second = source('two', '(defun call-it (n) (step-it n))', ['one']);
  const compiler = new KernelSession(), target = new KernelSession();
  try {
    const files = prepareLibrary(compiler, [first, second]);
    compiler.close();
    compiler.world.heap.collect();
    for (const { unit } of files) target.load(unit);
    assert.deepEqual(output(target)(target.evaluate('(list (call-it 4) (step-it 6))')), ['(5 7)']);
    assert.throws(() => prepareLibrary(target, [second, first]), /requires earlier module one/);
    assert.throws(() => prepareLibrary(target, [first, first]), /duplicate library module one/);
    assert.throws(() => prepareLibrary(target, [{ ...first, macros: ['LAST'] }]), /did not install macro LAST/);
  } finally { compiler.close(); target.close(); }
});

test('the introductory library example filters structures through LOOP', t => {
  const session = new Session();
  t.after(() => session.close());
  assert.deepEqual(output(session)(session.evaluate(`(defstruct sample name (count 0 :type integer))
(defun busy (samples)
  (loop for s in samples
        when (plusp (sample-count s))
          collect (sample-name s)))
(busy (list (make-sample :name 'x)
            (make-sample :name 'y :count 3)))`)), ['(Y)']);
});
