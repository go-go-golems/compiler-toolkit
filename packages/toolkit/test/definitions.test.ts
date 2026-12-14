import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk, Documented } from '@go-go-golems/compiler-toolkit';

test('completion does not inspect a live value or run the graph', () => {
  let inspections = 0;
  const ir = tk.ir('demo').doc({ summary: 'An expression language.' })
    .op('read', { args: 1, attrs: { index: 'i32' }, rep: 'i32' });
  ir.opNamed('read').doc(({ revision }) => {
    inspections++;
    return { summary: 'Read an element.', detail: `Revision ${revision}`, examples: ['b.read(x, { index: 0 })'] };
  });
  const g = tk.graph('example').node('source', () => 'a').node('parse', ['source'], text => text.length);
  g.stageNamed('parse').doc({ summary: 'Parse the input.' });
  assert.equal(g.stageNamed('parse').help().summary, 'Parse the input.');
  assert.equal(g.runs('parse'), 0);
  assert.deepEqual(ir.complete('rea'), [{ name: 'read', args: 1, attrs: ['index'], rep: 'i32' }]);
  assert.equal(inspections, 0);
  assert.equal(ir.opNamed('read').help({ revision: 7 }).detail, 'Revision 7');
  assert.equal(inspections, 1);
  const rules = tk.rules('rewrite', ir).rule('fold-read');
  rules.ruleNamed('fold-read').doc({ summary: 'Fold a known element.' });
  assert.equal(rules.list[0].help().summary, 'Fold a known element.');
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
  const variant = original.derive('experiment').replace('emit', changed).remove('finish');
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
  assert.throws(() => original.remove('emti'), /emit/);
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
  const display = g.stageNamed('display').output('Show').output('Print');
  const length = g.stageNamed('length').output('Count').doc(() => { throw Error('help was not requested'); });
  deps.pop();
  const stages = g.stages();
  assert.equal(g.help().summary, 'Inspect a message.');
  assert.ok(length instanceof Documented);
  assert.equal(stages[1], length);
  assert.equal(stages[2], display);
  assert.deepEqual(stages.map(s => s.name), ['source', 'length', 'display']);
  assert.deepEqual(stages.map(s => s.dependencies), [[], ['source'], ['source', 'length']]);
  assert.deepEqual(stages.filter(s => s.label !== undefined).map(s => s.label), ['Count', 'Print']);
  assert.deepEqual(stages.map(s => s.runs), [0, 0, 0]);
  (display.dependencies as string[]).reverse();
  assert.deepEqual(display.dependencies, ['source', 'length']);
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
