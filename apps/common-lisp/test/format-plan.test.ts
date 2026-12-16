import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCompiler } from '../src/world/format-plan.ts';

test('FORMAT graph preserves omitted and computed parameters, Unicode and clause positions', () => {
  const control = "🐾~[~V,#,,'🌍,+3,-2@:/foo::bar/~:;~{~A~^, ~}~]";
  const g = formatCompiler(control);
  assert.equal(g.stages().get('plan').name, 'plan');
  const [first, choice] = g.get('plan').body;
  assert.deepEqual(first, { kind: 'literal', text: '🐾', start: 0, end: 2 });
  assert(choice.kind === 'choose');
  assert.equal(choice.separators[0].colon, true);
  const call = choice.clauses[0][0];
  assert(call.kind === 'directive');
  assert.equal(call.at && call.colon, true);
  assert.equal(call.name, 'FOO::BAR');
  assert.equal(control.slice(call.start, call.end), "~V,#,,'🌍,+3,-2@:/foo::bar/");
  assert.deepEqual(call.parameters, [{ kind: 'argument' }, { kind: 'remaining' }, { kind: 'omitted' },
    { kind: 'character', value: '🌍' }, { kind: 'number', value: 3n }, { kind: 'number', value: -2n }]);
  const extended = g.node('count', ['tokens'], tokens => tokens.filter(t => t.kind === 'directive').length);
  assert.equal(extended.get('count'), 8);
  assert.equal(choice.clauses[1][0].kind, 'iterate');
});

test('FORMAT separates logical affixes from justification and diagnoses unmatched delimiters', () => {
  const [a, b] = formatCompiler('~<~S~;~A~>~:<text~@;~W~:@>').get('plan').body;
  assert.equal(a.kind, 'justify');
  assert.equal(b.kind, 'logical');
  for (const [text, offset] of [['ab~{~]', 4], ['~[', 0], ['~<~D~;~S~:>', 2],
    ['a~/', 1], ['~;', 0], ['a~', 1], ['~K', 0]] as const)
    assert.throws(() => formatCompiler(text).get('plan'), new RegExp('FORMAT at ' + offset));
});

test('justification rejects layout nested in its fields or sharing an overflow control', () => {
  for (const control of ['~W', '~_', '~I', '~:T', '~:@T', '~<~:>']) {
    for (const text of ['~<~{' + control + '~}~>', '~<~:;~>' + control, control + '~<~:;~>'])
      assert.throws(() => formatCompiler(text).get('plan'), /pretty printing/, text);
    assert.equal(formatCompiler('~<~A~;~A~>' + control).get('plan').body.length, 2);
  }
});

test('implicit fill lowers to the existing newline directive without changing source tokens', () => {
  const control = 'p ~<a b~;~@{~A~^🐾   ~}~[X Y~;Z~]~<q r~:>~;c d~:@> s';
  const graph = formatCompiler(control)
    .node('explicit', ['tokens'], tokens => tokens.filter(t => t.kind === 'directive' && t.code === '_'));
  assert(graph.stages().describe().every(stage => !stage.runs));
  const [prefix, block, suffix] = graph.get('plan').body;
  assert(prefix.kind === 'literal' && suffix.kind === 'literal' && block.kind === 'logical');
  assert.equal(block.clauses[0].length, 1);
  assert.equal(block.clauses[2].length, 1);
  const [loop, choice, nested] = block.clauses[1];
  assert(loop.kind === 'iterate' && choice.kind === 'choose' && nested.kind === 'logical');
  const [a, b] = [loop.clauses[0][3], choice.clauses[0][1]];
  for (const [op, position] of [[a, control.indexOf('~}')], [b, control.indexOf('Y')]] as const)
    assert.deepEqual(op, { kind: 'directive', start: position, end: position,
      code: '_', parameters: [], colon: true, at: false });
  assert.equal(nested.clauses[0].length, 1);
  assert.deepEqual(graph.get('explicit'), []);
  const [line] = formatCompiler('~<~:\n   x   y~:@>').get('plan').body;
  assert(line.kind === 'logical');
  assert.deepEqual(line.clauses[0].map(op => op.kind === 'literal' ? op.text : op.kind),
    ['directive', '   x   ', 'directive', 'y']);
});
