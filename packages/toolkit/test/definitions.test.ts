import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk, Documented } from '@go-go-golems/compiler-toolkit';

test('completion does not inspect a live value or run the graph', () => {
  let inspections = 0;
  const ir = tk.ir('demo').doc({ summary: 'An expression language.' })
    .op('read', { args: 1, attrs: { index: 'i32' }, rep: 'i32' });
  ir.ops().get('read').doc(({ revision }) => {
    inspections++;
    return { summary: 'Read an element.', detail: `Revision ${revision}`, examples: ['b.read(x, { index: 0 })'] };
  });
  const g = tk.graph('example').node('source', () => 'a').node('parse', ['source'], text => text.length);
  g.stages().get('parse').doc({ summary: 'Parse the input.' });
  assert.equal(g.stages().get('parse').help().summary, 'Parse the input.');
  assert.equal(g.runs('parse'), 0);
  assert.deepEqual(ir.complete('rea'), [{ name: 'read', args: 1, attrs: ['index'], rep: 'i32' }]);
  assert.equal(inspections, 0);
  assert.equal(ir.ops().get('read').help({ revision: 7 }).detail, 'Revision 7');
  assert.equal(inspections, 1);
  const rules = tk.rules('rewrite', ir).rule('fold-read');
  rules.rules().get('fold-read').doc({ summary: 'Fold a known element.' });
  assert.deepEqual(rules.rules().describe(), [{ name: 'fold-read', text: null }]);
  assert.equal(rules.rules().get('fold-read').help().summary, 'Fold a known element.');
  assert.equal(tk.fragment('f').doc({ summary: 'F' }).help().summary, 'F');
  assert.equal(tk.analysis('a', () => 0).doc(() => ({ summary: 'A' })).help().summary, 'A');
});

test('binding parameters and deriving a pipeline preserve the original and the pass instruments', () => {
  const ir = tk.ir('demo');
  const count = tk.param('count').integer().min(0).default(2).doc({ summary: 'Number of copies.' });
  const mode = tk.param('mode').choice({ body: { summary: 'Body' }, script: { summary: 'Script' } }).default('body');
  assert.equal(mode.control().value, 'body');
  assert.equal(mode.control('script').kind, 'choice');
  assert.throws(() => mode.read('constructor'), /expects one of body, script/);
  const enabled = tk.param('enabled').boolean().default(true);
  const log: number[] = [];
  const emit = tk.pass('emit').params({ count, enabled })
    .doc(({ params }) => ({ summary: `Emit ${params.count}` }))
    .module((_, options) => { if (options.enabled) log.push(options.count); });
  const finish = tk.pass('finish').module(() => { log.push(-1); });
  const original = tk.pipeline('default', ir).use(emit, finish);
  const changed = emit.with({ count: 5 });
  const variant = original.derive('experiment');
  variant.steps().get('0:emit').replace(changed);
  variant.steps().get('1:finish').disable();
  const run = (pipeline: typeof original) => ir.module().apply(pipeline);
  run(original);
  run(variant);
  tk.instrument(tk.instruments.skip(['emit']), () => run(original));
  run(original);
  assert.deepEqual(log, [2, -1, 5, -1, 2, -1]);
  assert.equal(emit.help().summary, 'Emit 2');
  assert.equal(changed.help().summary, 'Emit 5');
  assert.equal(changed.controls()[0].value, 5);
  assert.equal(changed.controls()[0].help.summary, 'Number of copies.');
  assert.throws(() => emit.with({ count: -1 }), /count must be at least 0/);
  assert.throws(() => emit.with({ count: 0.5 }), /count expects an integer/);
  assert.throws(() => original.steps().get('0:emti'), /emit/);
  assert.throws(() => tk.ir('other').module().apply(original), /expects demo/);
});

test('invalidating a stage releases its own cached artifact and replays dependent stages lazily', () => {
  const graph = tk.graph('inspection').node('artifact', () => ({ version: 1 })).node('view', ['artifact'], a => a.version);
  graph.set('artifact', { version: 2 });
  assert.equal(graph.get('view'), 2);
  graph.invalidate('artifact');
  assert.equal(graph._nodes.get('artifact')!.value, undefined);
  assert.equal(graph.runs('view'), 1);
  assert.equal(graph.get('view'), 1);
  assert.equal(graph.runs('view'), 2);
});

test('stage handles expose live observations and detached edges without running code', () => {
  const deps: ['source'] = ['source'];
  const g = tk.graph('routes')
    .doc({ summary: 'Inspect a message.' })
    .node('source', () => 'abc')
    .node('length', deps, s => s.length)
    .node('display', ['source', 'length'], (s, n) => s + ':' + n);
  const display = g.stages().get('display').output('Show').output('Print');
  const length = g.stages().get('length').output('Count').doc(() => { throw Error('help was not requested'); });
  deps.pop();
  const stages = g.stages();
  assert.equal(g.help().summary, 'Inspect a message.');
  assert.ok(length instanceof Documented);
  assert.equal(stages.get('length'), length);
  assert.equal(stages.get('display'), display);
  assert.deepEqual(stages.map(s => s.name), ['source', 'length', 'display']);
  assert.deepEqual(stages.describe().map(s => s.dependencies), [[], ['source'], ['source', 'length']]);
  assert.deepEqual(stages.filter(s => s.label !== undefined).map(s => s.label), ['Count', 'Print']);
  assert.deepEqual(stages.map(s => s.runs), [0, 0, 0]);
  display.describe().dependencies.reverse();
  assert.deepEqual(display.dependencies().map(s => s.name), ['source', 'length']);
  assert.equal(g.get('length'), 3);
  assert.equal(display.runs, 0);
  assert.equal(length.assigned, false);
  g.set('length', 9);
  assert.equal(length.assigned, true);
  assert.equal(g.get('display'), 'abc:9');
  g.invalidate('length');
  assert.equal(length.assigned, false);
  assert.equal(length.runs, 1);
  assert.equal(g.get('display'), 'abc:3');
  assert.equal(length.runs, 2);
});

test('filtered views constrain lookup and dependency order preserves repeated inputs', () => {
  const g = tk.graph('double').node('n', () => 3).node('total', ['n', 'n'], (x, y) => x + y);
  const chosen = g.stages().filter(s => s.name === 'total');
  assert.throws(() => chosen.get('n'), /no node 'n'/);
  const total = chosen.get('total');
  assert.deepEqual(total.dependencies().map(dep => dep.name), ['n', 'n']);
  assert.equal(total.runs, 0);
  const source = total.dependencies().get('n');
  assert.equal(total.get(), 6);
  assert.equal(source.set(4).get(), 4);
  assert.equal(total.get(), 8);
  source.invalidate();
  assert.equal(total.get(), 6);
  const ir = tk.ir('math').op('read');
  const ops = ir.ops();
  ir.op('other');
  assert.ok(ops.has('other'));
  const a = tk.rules('a', ir).rule('same'), b = tk.rules('b', ir).rule('same');
  const combined = a.with(b).rules();
  assert.equal(combined.get('same'), a.rules().get('same'));
  assert.equal(combined.filter(r => r !== a.rules().get('same')).get('same'), b.rules().get('same'));
  assert.equal(ops.filter(op => op.name === 'read').get('read'), ops.get('read'));
  assert.deepEqual(ops.describe().map(o => o.name), ['param', 'read', 'other']);
});

test('redeclaring a stage preserves its handle and invalidates downstream cache entries', () => {
  const g = tk.graph('replace')
    .node('input', () => 3)
    .node('x', () => 1)
    .node('y', ['x'], x => x + 1)
    .node('z', ['y'], y => y * 2);
  const x = g.stages().get('x').output('Current x');
  assert.equal(g.get('z'), 4);
  g.node('x', ['input'], n => n * n);
  assert.equal(g.get('z'), 20);
  assert.equal(g.stages().get('x'), x);
  assert.equal(x.label, 'Current x');
  assert.deepEqual(x.describe().dependencies, ['input']);
  assert.equal(x.runs, 2);
  x.set(7);
  assert.equal(g.get('z'), 16);
  g.node('x', () => 2);
  assert.equal(x.assigned, false);
  assert.equal(g.get('z'), 6);
  assert.equal(g.get('z'), 6);
  assert.equal(g.runs('z'), 4);
});

test('a stage graph: a stage whose new value is the same keeps the old one, and nothing after it runs', () => {
  const g = tk
    .graph('early')
    .node('text', () => 'a  b')
    .node('words', ['text'], text => text.split(/\s+/), { same: (old, now) => old.join() === now.join() })
    .node('count', ['words'], words => words.length);
  assert.equal(g.get('count'), 2);
  const words = g.get('words');
  g.set('text', 'a b');
  assert.equal(g.get('count'), 2);
  assert.equal(g.get('words'), words, 'the old value stays');
  assert.deepEqual([g.runs('words'), g.runs('count')], [2, 1]);
  assert.equal(g.get('count'), 2);
  assert.equal(g.runs('words'), 2, 'the comparison is not repeated');
  g.set('text', 'a b c');
  assert.equal(g.get('count'), 3);
  assert.deepEqual([g.runs('words'), g.runs('count')], [3, 2]);
  // a stage without dependencies, computed again on request
  let clock = 0;
  const h = tk.graph('clock').node('hour', () => Math.floor(clock++ / 2), { same: (old, now) => old === now }).node('text', ['hour'], hour => `${hour} h`);
  assert.equal(h.get('text'), '0 h');
  h.invalidate('hour');
  assert.equal(h.get('text'), '0 h');
  assert.equal(h.runs('text'), 2, 'invalidate forgets the value, so there is nothing to compare with');
  // @ts-expect-error same is a function
  assert.throws(() => tk.graph('bad').node('a', () => 1, { same: true }), /same needs a function/);
});
