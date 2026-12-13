import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalog, gatherJS } from '../build/js-projects.ts';
import { execute, jsAdapter } from '../src/js/compiler.ts';

for (const { spec, files } of gatherJS()) {
  test('guided JS example · ' + spec.id, async () => {
    const adapter = jsAdapter();
    const result = await adapter.compile(files, spec.compile, () => {});
    assert.ok(result.ok && !result.diagnostics.length, JSON.stringify(result.diagnostics));
    assert.ok(!result.files.includes('README.md'));
    assert.ok(result.trace.functions[spec.focus.fn!]?.some(s => s.ir), Object.keys(result.trace.functions).join(', '));
    const listing = await adapter.output('bytecode', () => {});
    const value = await execute(listing.program as Parameters<typeof execute>[0]);
    const answer = JSON.stringify(catalog.find(p => p.id === spec.id)!.expected);
    assert.equal(JSON.stringify(value), answer);
    assert.ok(files['README.md'].includes('`' + answer + '`'));
  });
}
