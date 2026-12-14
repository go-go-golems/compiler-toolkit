// Run the trusted repository's JS fences in document order. Each chapter is
// one module, so examples cannot quietly rely on the previous chapter's state.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const checks = {
  'api-design': `
    assert.equal(build().run('twice', [21]), 42)
    assert.equal(m.run('fourTimes', [3]), 12)
    assert.deepEqual(outputs.map(stage => stage.name), ['raw', 'answer'])
    assert.equal(g.get('answer'), 42)
    assert.equal(g.runs('raw'), 1)
    assert.deepEqual(suggestions.map(op => op.name), ['add'])
    assert.equal(help.highlights.length, 2)
    assert.equal(controls[0].value, true)
    console.log('two outputs, one raw build, two operand highlights')
  `,
  'optimization-studies': `
    const counts = rows => rows.map(r => [...JSON.parse(r.name), r.runs, r.changed])
    assert.deepEqual(counts(folded.base.rows), [['literal', 'early', 'fold', 1, 1], ['literal', 'cleanup', 'dce', 1, 1]])
    assert.deepEqual(counts(dynamic.base.rows), [['argument', 'early', 'fold', 1, 0], ['argument', 'cleanup', 'dce', 1, 0]])
    assert.equal(shorter.result.reused, 2)
    assert.equal(shorter.rows.length, 0)
    assert.deepEqual(counts(local.rows).map(row => row[1]), ['simplify/early', 'cleanup/after-fold'])
    assert.equal(result.run('entry', [5]), 7)
    for (const pair of [folded, dynamic]) for (const sample of [pair.base, pair.edit]) {
      console.log(JSON.stringify({ visits: counts(sample.rows), values: sample.result.fn('entry').size }))
    }
    console.log('warm replay:', shorter.result.reused, 'reused,', shorter.result.executed, 'executed')
  `,
};

for (const [name, check] of Object.entries(checks)) {
  const file = 'packages/toolkit/docs/' + name + '.md';
  const examples = [...readFileSync(file, 'utf8').matchAll(/^```js\n([\s\S]*?)^```/gm)].map(m => m[1]);
  console.log(file, examples.length, 'JS blocks');
  const input = ["import assert from 'node:assert/strict'", ...examples, check].join('\n');
  execFileSync(process.execPath, ['--conditions=ctk-source', '--input-type=module'], {
    input, stdio: ['pipe', 'inherit', 'inherit'],
  });
}
