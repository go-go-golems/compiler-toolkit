// Run inside this ticket's cl/stages Gate suite. Count producers, never times.
import assert from 'node:assert/strict';
import { Heap, Session, World, bytecodeCompiler, reader } from '@go-go-golems/ctk-common-lisp';
import { compiler } from '@go-go-golems/ctk-scheme';

const record = (kind, data) => console.log(kind, JSON.stringify(data));
const snapshot = g => Object.fromEntries(g.names.map(k => [k, g.runs(k)]));

// The two clients use the same public handles. Reading a description must be
// passive, even while a downstream cached value is awaiting recomputation.
function watch(g, label) {
  const previous = snapshot(g);
  assert.ok(Object.values(previous).every(n => n === 0));
  return (phase, ...expected) => {
    const before = snapshot(g);
    const details = g.stages().describe();
    assert.deepEqual(snapshot(g), before);
    assert.deepEqual(Object.fromEntries(details.map(d => [d.name, d.runs])), before);
    if (phase === 'describe') record('GRAPH', { label, inputs: Object.fromEntries(details.map(d => [d.name, d.dependencies])) });
    const ran = g.names.filter(k => before[k] !== previous[k]);
    record('DEMAND', { label, phase, ran, counts: before });
    assert.deepEqual(ran.sort(), expected.sort(), phase);
    for (const key of ran) assert.equal(before[key], previous[key] + 1);
    Object.assign(previous, before);
  };
}

function lowLevel() {
  // No user macro environment here. Invalidate only passive inputs.
  const world = new World(), input = reader(world, '(let ((tmp 40)) (+ tmp 2))');
  try {
    const g = bytecodeCompiler(world, input.read());
    const check = watch(g, 'lisp');
    check('describe');
    const first = g.get('core');
    check('core', 'syntax', 'resolved', 'core');
    const code = g.get('bytecode');
    check('bytecode', 'bytecode');
    assert.equal(g.get('core'), first);
    assert.equal(g.get('bytecode'), code);
    check('unchanged');
    g.invalidate('resolved');
    check('invalidate resolved');
    const next = g.get('bytecode');
    check('rebuild', 'resolved', 'core', 'bytecode');
    const second = g.get('core');
    assert.notEqual(second, first);
    assert.notEqual(next, code);
    // Compare source-level binding identities without prescribing instructions.
    assert.deepEqual(second.bindings.map(b => b.name), first.bindings.map(b => b.name));
    assert.equal(g.get('bytecode'), next);
    check('unchanged after rebuild');
  } finally {
    input.close();
  }
}

function scheme() {
  // A use-site binding even shadows +. The macro template sees its original +.
  const source = `(define-syntax add-one
    (syntax-rules () ((_ operand) (let ((tmp 1)) (+ tmp operand)))))
    (let ((tmp 40) (+ -)) (add-one (add-one tmp)))`;
  const g = compiler(source, { file: 'hygiene.scm' });
  const check = watch(g, 'scheme');
  check('describe');
  const forms = g.get('forms');
  check('forms', 'source', 'file', 'forms');
  const first = g.get('expanded');
  check('expanded', 'modules', 'expanded');
  const direct = g.get('direct');
  check('direct', 'heap', 'direct');
  const checked = g.get('checked');
  check('checked', 'L0', 'L1', 'L2', 'L3', 'checked');
  assert.equal(g.get('expanded'), first);
  assert.equal(g.get('checked'), checked);
  assert.equal(g.get('direct'), direct);
  check('unchanged');

  const routes = [[direct, checked]];
  // A private branch becomes stale without touching the shared expansion.
  g.stages().get('L2').invalidate();
  assert.equal(g.get('direct'), direct);
  check('invalidate L2 then direct');
  const checkedAgain = g.get('checked');
  check('checked after L2', 'L2', 'L3', 'checked');
  assert.equal(checkedAgain.run(), 42);

  g.invalidate('expanded');
  check('invalidate expanded');
  const secondDirect = g.get('direct');
  check('direct after expansion', 'expanded', 'direct');
  const second = g.get('expanded');
  assert.notEqual(first, second);
  assert.equal(g.get('forms'), forms);
  routes.push([secondDirect, g.get('checked')]);
  check('checked after expansion', 'L0', 'L1', 'L2', 'L3', 'checked');
  for (const [i, expansion] of [first, second].entries()) {
    const names = expansion.bindings.filter(b => b.name === 'tmp');
    assert.equal(names.length, 3);
    assert.equal(new Set(names.map(b => b.id)).size, 3);
    const answers = routes[i].map(app => app.run());
    assert.deepEqual(answers, [42, 42]);
    record('BINDINGS', { client: 'scheme', expansion: i + 1, tmp: names.map(b => b.id), answers });
  }
  check('after execution');
}

const definitions = `
  (defmacro add-one (operand)
    (let ((tmp (make-symbol "TMP")))
      (list 'let (list (list tmp 1)) (list '+ tmp operand))))
  (defparameter *attempts* 0)
  (defparameter *hooks* 0)
  (defparameter *arguments* 0)
  (defparameter *calls* 0)
  (defun tick () (incf *arguments*) 21)
  (defun twice (x) (incf *calls*) (+ x x))
  (define-compiler-macro twice (&whole whole x)
    (incf *attempts*)
    (if (integerp x) (* x 2) whole))
  (setq *macroexpand-hook*
    (lambda (fn form env)
      (when (eq fn (compiler-macro-function 'twice)) (incf *hooks*))
      (funcall fn form env)))`;

function live(stress, observe) {
  const world = new World(new Heap({ stress, verify: true }));
  const session = new Session(world);
  const counter = key => Number(world.heap.integerValue(world.symbol(world.current.find('*' + key + '*')).value.get()));
  const effects = () => ['ATTEMPTS', 'HOOKS', 'ARGUMENTS', 'CALLS'].map(counter);
  const events = [];
  const policy = { stress, observe };
  try {
    session.evaluate(definitions);
    if (observe) session.observe(e => events.push(e));

    let linked = 0, inspect;
    session.use({ compile(g) {
      // Machine.run asks for bytecode before the backend sees this graph.
      // Use an actual extension and require both consumer paths to stay cached.
      linked++;
      const pre = effects(), before = snapshot(g);
      assert.deepEqual(before, { syntax: 1, resolved: 1, core: 1, bytecode: 1 });
      const ext = g.node('audit', ['core', 'bytecode'], (core, code) => ({ core, code }));
      assert.equal(ext.stages().get('audit').describe().runs, 0);
      const data = ext.get('audit');
      assert.equal(data, ext.get('audit'));
      assert.equal(data.core, g.get('core'));
      assert.equal(data.code, g.get('bytecode'));
      ext.stages().describe();
      assert.deepEqual(snapshot(ext), { ...before, audit: 1 });
      assert.deepEqual(effects(), pre);
      inspect(data.core);
    } });

    // The two TMP symbols introduced in this one form are distinct even
    // though both have exactly the same spelling as the caller's symbol.
    inspect = core => {
      const tmp = core.bindings.filter(b => world.symbol(b.name).name === 'TMP');
      assert.equal(tmp.length, 3);
      assert.equal(new Set(tmp.map(b => b.name)).size, 3);
      assert.equal(tmp.filter(b => world.symbol(b.name).home === undefined).length, 2);
      assert.ok(tmp.some(b => b.name === world.current.find('TMP')));
    };
    const result = session.evaluate('(let ((tmp 40)) (add-one (add-one tmp)))', 'hygiene.lisp');
    assert.equal(linked, 1);
    assert.deepEqual(result.map(x => world.heap.integerValue(x)), [42n]);
    const expanded = events.filter(e => e.operator === 'ADD-ONE').length;
    assert.equal(expanded, observe ? 2 : 0);
    record('BINDINGS', { client: 'lisp', ...policy, tmp: 3, uninterned: 2, expanded, answer: 42 });

    const inputs = [
      ['decline', '(twice (tick))', 1, 0, 1, 1],
      ['accept', '(twice 21)', 1, 1, 0, 0],
      ['nested', '(values (twice (tick)) (twice 21))', 2, 1, 1, 1],
      ['funcall', "(funcall #'twice (tick))", 1, 0, 1, 1],
      ['notinline', '(let () (declare (notinline twice)) (twice (tick)))', 0, 0, 1, 1],
    ];
    for (const [name, source, attempts, rewrites, args, calls] of inputs) {
      const before = effects(), n = linked;
      events.length = 0;
      inspect = () => assert.deepEqual(effects().map((v, i) => v - before[i]), [attempts, attempts, 0, 0]);
      const packet = session.evaluate(source, name + '.lisp').map(w => Number(world.heap.integerValue(w)));
      const counts = effects().map((v, i) => v - before[i]);
      const reported = events.filter(e => e.kind === 'compiler-macro');
      record('OBSERVE', { name, ...policy, counts, reported, packet });
      assert.equal(linked, n + 1);
      assert.deepEqual(counts, [attempts, attempts, args, calls]);
      assert.equal(reported.length, observe ? rewrites : 0);
      for (const event of reported) {
        assert.equal(event.operator, 'TWICE');
        assert.equal(event.file, name + '.lisp');
        assert.equal(source.slice(event.start, event.end), '(twice 21)');
        assert.equal(event.after, '42');
      }
      assert.deepEqual(packet, name === 'nested' ? [42, 42] : [42]);
    }
    record('LINKS', { ...policy, linked, counts: effects() });
  } finally {
    session.close();
  }
}

lowLevel();
scheme();
for (const stress of [false, true]) for (const observe of [false, true]) live(stress, observe);
record('VERDICT', { passive: true, singleDemand: true, noRepeatedMacroEffects: true });
