import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_NATIVE, bailoutCounts, compileSource, compileWhole, recordProfile, runWhole, translate } from '../src/index.ts';
import { HOT } from '../src/narrow.ts';

test('a dictionary prototype method validates until assignment replaces it', () => {
  const source = `
    function P() {}
    Object.defineProperty(P.prototype, "x", {get: function() {}});
    P.prototype.m = function first() { return 1; };
    P.prototype.read = function read() { return this.m; };
    var p = new P();
    var sum = 0;
    for (var i = 0; i < ${HOT}; i++) sum += p.read()();
  `;
  const compiled = (text: string) => translate(compileSource(text).program).module;
  const profile = recordProfile(compiled(source), { write: () => {} });
  const run = compiled(source + `
    P.prototype.m = function second() { return 2; };
    console.log(sum, p.read()());
  `);
  const p = compileWhole(run, { profile, countBailouts: true });
  assert.deepEqual([...p.rejected], []);
  const result = runWhole(p, NO_NATIVE ? 'wasm' : 'native');
  assert.equal(result.code, 0);
  assert.equal(result.stdout, `${HOT} 2\n`);
  const exits = bailoutCounts(p, result.stderr).bailouts.filter(b => b.site.startsWith('read#'));
  assert.deepEqual(exits.map(b => [b.guard, b.count]), [['check_maps', 1]]);
});
