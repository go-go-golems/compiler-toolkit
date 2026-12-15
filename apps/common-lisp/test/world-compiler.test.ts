import assert from 'node:assert/strict';
import { test } from 'node:test';
import { World } from '../src/world/world.ts';
import { reader } from '../src/world/reader.ts';
import { compiler, compileForm } from '../src/world/resolve.ts';
import { verifyCore } from '../src/world/analyze.ts';
import type { Expr } from '../src/world/core.ts';

function parse(source: string, world = new World()) {
  const input = reader(world, source, 'scope.lisp');
  try {
    return compileForm(world, input.read()!);
  } finally {
    input.close();
  }
}

function node<K extends Expr['tag']>(e: Expr, tag: K) {
  assert.equal(e.tag, tag);
  return e as Expr & { tag: K };
}

test('the compiler graph supports lazy inspection and a derived capture-layout pass', () => {
  const world = new World();
  const input = reader(world, '(lambda (a b c) (lambda () (lambda () a)))');
  const graph = compiler(world, input.read()!).node('layout', ['core'], p => p.lambdas.map(f => f.captures.length));
  assert(graph.stages().describe().every(s => !s.runs));
  assert.match(graph.stages().get('core').help({ revision: 2 }).detail!, /revision 2/);
  assert.equal(graph.runs('syntax'), 0);
  assert.deepEqual(graph.get('layout'), [0, 0, 1, 1]);
  const resolved = graph.get('resolved');
  assert(resolved.lambdas.every(f => f.captures.length === 0));
  verifyCore(graph.get('core'));
  assert.equal(graph.runs('resolved'), 1);
  input.close();
});

test('only the mutable counter is shared, and a dropped capture invalidates the plan', () => {
  const program = parse(`(defun make-counter (n)
    (lambda (&optional (delta 1 provided))
      (setq n (+ n delta)) (values n provided)))`);
  const [, make, update] = program.lambdas;
  const [n] = make.params.required;
  assert.equal(program.bindings[n].assigned, true);
  assert.equal(program.bindings[n].captured, true);
  assert.deepEqual(update.captures, [n]);
  const [set, values] = node(update.body, 'seq').forms;
  assert.equal(node(set, 'set').target, n);
  assert.equal(set.context, 'discard');
  assert.equal(node(values, 'values').context, 'all');
  assert.equal(node(node(values, 'values').args[1], 'read').id, update.params.optional[0].supplied);
  update.captures.pop();
  assert.throws(() => verifyCore(program), /stale capture plan/);
});

test('lambda defaults see earlier parameters and capture their own outer dependencies', () => {
  const world = new World();
  const program = parse(`(let ((x 4))
    (lambda (a &optional (x x xp) &rest tail &key ((:k k) xp kp) z &allow-other-keys &aux (tally k))
      (values a x tail k z tally kp)))`, world);
  const [, f] = program.lambdas;
  const { optional, rest, keys, allowOtherKeys, aux } = f.params;
  const [x] = optional;
  assert.deepEqual(f.captures, [node(x.init, 'read').id]);
  assert.notEqual(f.captures[0], x.id);
  assert.notEqual(rest, undefined);
  assert(allowOtherKeys);
  assert.deepEqual(keys!.map(k => k.keyword), [world.keyword('K'), world.keyword('Z')]);
  assert.equal(node(keys![0].init, 'read').id, x.supplied);
  assert.equal(node(aux[0].init, 'read').id, keys![0].id);
  assert.throws(() => parse('(lambda (&rest x &optional y) y)', world), /misplaced lambda-list/);
  assert.throws(() => parse('(lambda (x &key x) x)', world), /duplicate lambda variable/);
});

test('parallel and sequential initializer visibility differ even for the same variable name', () => {
  for (const op of ['let', 'let*']) {
    const p = parse('(let ((x 1)) (' + op + ' ((x 2) (y x)) (values x y)))');
    const outer = node(p.lambdas[0].body, 'let');
    const inner = node(outer.body, 'let');
    const source = node(inner.bindings[1].init, 'read');
    assert.equal(source.id, (op === 'let' ? outer : inner).bindings[0].id);
    if (op === 'let') {
      source.id = inner.bindings[0].id;
      assert.throws(() => verifyCore(p), /out of scope/);
    }
  }
});

test('flet separates function and variable bindings while labels resolves mutual references', () => {
  const p = parse('(let ((f 9)) (flet ((f () f)) (values f (f) #\'f)))');
  const outer = node(p.lambdas[0].body, 'let');
  const inner = node(outer.body, 'let');
  assert.deepEqual(p.lambdas[1].captures, [outer.bindings[0].id]);
  const [v, call, fn] = node(inner.body, 'values').args;
  assert.equal(node(v, 'read').id, outer.bindings[0].id);
  assert.equal(node(node(call, 'call').fn, 'read').id, inner.bindings[0].id);
  assert.equal(node(fn, 'read').id, inner.bindings[0].id);
  const q = parse('(labels ((a () (b)) (b () (a))) #\'a)');
  const group = node(q.lambdas[0].body, 'let');
  assert(group.recursive);
  assert.deepEqual(q.lambdas[1].captures, [group.bindings[1].id]);
  assert.deepEqual(q.lambdas[2].captures, [group.bindings[0].id]);
});

test('local and global special declarations select dynamic reads without capturing values', () => {
  const world = new World();
  world.symbol(world.intern('*GLOBAL*')).special = true;
  const p = parse(`(let ((x 1) (*global* 2)) (declare (special x))
    (lambda () (setq x *global*) (let ((x 3)) x)))`, world);
  const [entry, f] = p.lambdas;
  assert.deepEqual(f.captures, []);
  for (const b of node(entry.body, 'let').bindings) assert.equal(p.bindings[b.id].kind, 'special');
  const [set, local] = node(f.body, 'seq').forms;
  assert.equal(node(set, 'set').target, world.intern('X'));
  assert.equal(node(node(set, 'set').value, 'global').name, world.intern('*GLOBAL*'));
  assert.equal(node(node(local, 'let').body, 'read').id, node(local, 'let').bindings[0].id);
});

test('lexical transfers retain target identities, including forward jumps to the end', () => {
  const p = parse(`(block finish (tagbody start
      (listen (lambda () (go done))) (go start)
      (listen (lambda () (return-from finish (values 1 2)))) done))`);
  const block = node(p.lambdas[0].body, 'block');
  const tags = node(block.body, 'tagbody');
  assert.deepEqual(p.lambdas[1].captures, [tags.id]);
  assert.deepEqual(p.lambdas[2].captures, [block.id]);
  assert.equal(node(tags.forms[1], 'go').index, 0);
  const jump = node(p.lambdas[1].body, 'go');
  assert.equal(jump.index, tags.forms.length);
  jump.index++;
  assert.throws(() => verifyCore(p), /invalid tagbody destination/);
  assert.throws(() => parse('(go nowhere)'), /scope.lisp:0: unknown tag/);
  assert.throws(() => parse('(return-from lost)'), /scope.lisp:0: unknown block/);
});

test('ordinary operands, multiple result producers and cleanup receive distinct contexts', () => {
  const p = parse(`(catch (values :k :unused)
    (unwind-protect
      (multiple-value-bind (a b) (values)
        (throw :k (multiple-value-call #'list (values a b) (values))))
      (cleanup)))`);
  const entry = node(p.lambdas[0].body, 'catch');
  assert.equal(entry.key.context, 'one');
  const protect = node(entry.body, 'protect');
  assert.equal(protect.cleanup.context, 'discard');
  const mv = node(protect.value, 'mvBind');
  assert.equal(mv.value.context, 'all');
  const call = node(node(mv.body, 'throw').value, 'mvCall');
  assert.equal(call.fn.context, 'one');
  assert.deepEqual(call.args.map(x => x.context), ['all', 'all']);
  call.args[0].context = 'one';
  assert.throws(() => verifyCore(p), /wrong value context/);
});

test('operator recognition uses symbol identity, with independent source spans', () => {
  const world = new World();
  const source = '(other::if x x)';
  const other = world.makePackage('OTHER');
  const call = node(parse(source, world).lambdas[0].body, 'call');
  assert.equal(node(call.fn, 'function').name, other.find('IF'));
  assert.deepEqual(call.args.map(x => x.span.start), [source.indexOf('x'), source.lastIndexOf('x')]);
  assert.equal(node(call.args[0], 'global').name, node(call.args[1], 'global').name);
  assert.equal(parse("'#1=(x . #1#)", world).lambdas[0].body.tag, 'literal');
});

test('sparse and dense closures measure the benefit and limit of selective capture', () => {
  const source = (body: string) => '(lambda (a b c) (lambda () (values ' + body + ')))';
  const measurements = ['a', 'a b c'].map(s => {
    const [, owner, inner] = parse(source(s)).lambdas;
    return { enclosing: owner.params.required.length, captured: inner.captures.length };
  });
  assert.deepEqual(measurements, [{ enclosing: 3, captured: 1 }, { enclosing: 3, captured: 3 }]);
});

test('optional defaults can create nested closures before the parameter itself exists', () => {
  const p = parse('(lambda (x &optional (y (lambda () (setq x 1))) z) (values y z))');
  const [, owner, write] = p.lambdas;
  const [x] = owner.params.required;
  assert.equal(node(owner.params.optional[0].init, 'lambda').id, 2);
  assert.equal(node(write.body, 'set').target, x);
  assert.deepEqual(write.captures, [x]);
  assert(p.bindings[x].assigned && p.bindings[x].captured);
  p.bindings[x].assigned = false;
  assert.throws(() => verifyCore(p), /stale binding facts/);
});

test('all subsets of a three-variable environment propagate through a nested closure', () => {
  // Three names admit an interior gap as well as empty and full capture sets.
  const names = ['a', 'b', 'c'];
  const world = new World();
  for (let mask = 0; mask < (1 << names.length); mask++) {
    const selected = (_: unknown, i: number) => !!(mask & (1 << i));
    const use = names.filter(selected).reverse().join(' ');
    const p = parse('(lambda (a b c) (lambda () (lambda () (values ' + use + '))))', world);
    const [, owner, middle, inner] = p.lambdas;
    const needed = owner.params.required.filter(selected);
    assert.deepEqual(inner.captures, needed);
    assert.deepEqual(middle.captures, needed);
    verifyCore(p);
  }
});

test('short-circuit forms consume the primary once and preserve the last result sequence', () => {
  for (const source of ['(or (next) (values 1 2))', '(cond ((next)) (t (values 1 2)))']) {
    const root = node(parse(source).lambdas[0].body, 'let');
    const [temp] = root.bindings;
    assert.equal(node(temp.init, 'call').context, 'one');
    const choice = node(root.body, 'if');
    assert.equal(node(choice.test, 'read').id, temp.id);
    assert.equal(node(choice.then, 'read').id, temp.id);
    assert.equal(choice.else.context, 'all');
  }
  const choice = node(parse('(and (values 1 2) (values 3 4))').lambdas[0].body, 'if');
  assert.equal(choice.test.context, 'one');
  assert.equal(choice.then.context, 'all');
  const body = node(parse('(prog2 (a) (b) (c))').lambdas[0].body, 'seq');
  assert.equal(body.forms[0].context, 'discard');
  const primary = node(node(body.forms[1], 'mvProg1').value, 'values');
  assert.equal(primary.args.length, 1);
  assert.equal(primary.args[0].context, 'one');
  const mv = node(parse('(multiple-value-prog1 (b) (c))').lambdas[0].body, 'mvProg1');
  assert.equal(mv.value.context, 'all');
});

test('symbol and large integer tags compare by identity and numeric value respectively', () => {
  const p = parse('(tagbody (go 90000000000000000000) (go last) 90000000000000000000 (go last) last)');
  const { forms } = node(p.lambdas[0].body, 'tagbody');
  assert.deepEqual(forms.map(x => node(x, 'go').index), [2, 3, 3]);
});

test('special declarations do not escape a locally region or capture its lexical predecessor', () => {
  const p = parse('(let ((x 3)) (locally (declare (special x)) (lambda () x)) (lambda () x))');
  const [, dynamic, lexical] = p.lambdas;
  assert.equal(dynamic.body.tag, 'global');
  assert.deepEqual(dynamic.captures, []);
  assert.deepEqual(lexical.captures, [node(lexical.body, 'read').id]);
  assert.equal(parse('(defvar x)').lambdas[0].body.tag, 'specialDef');
  const special = node(parse('(defparameter x (values 3 4))').lambdas[0].body, 'specialDef');
  assert(special.always && special.init?.context === 'one');
});

test('no key section and an empty one remain distinguishable', () => {
  const p = parse('(values (lambda (&rest x) x) (lambda (&rest x &key) x))');
  assert.equal(p.lambdas[1].params.keys, undefined);
  assert.deepEqual(p.lambdas[2].params.keys, []);
});

test('quasiquote markers remain data in a quote and expand only in operator position', () => {
  assert.equal(parse("'`(,x)").lambdas[0].body.tag, 'literal');
  assert.equal(parse('`(,x)').lambdas[0].body.tag, 'call');
  assert.throws(() => parse('(ctk::unquote x)'), /unexpanded reader syntax UNQUOTE/);
});

test('a special parameter is dynamically visible to later default expressions and assignments', () => {
  const w = new World();
  const p = parse('(lambda (x &optional (y x)) (declare (special x)) (setq x y))', w);
  const f = p.lambdas[1];
  assert.equal(p.bindings[f.params.required[0]].kind, 'special');
  assert.equal(node(f.params.optional[0].init, 'global').name, w.intern('X'));
  const assignment = node(f.body, 'set');
  assert.equal(assignment.target, w.intern('X'));
  assert.equal(node(assignment.value, 'read').id, f.params.optional[0].id);
  assert.deepEqual(f.captures, []);
});
