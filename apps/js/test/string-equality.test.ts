import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_NATIVE, compileSource, compileWhole, recordProfile, runWhole, translate } from '../src/index.ts';
import { HOT } from '../src/narrow.ts';

test('literal equality shares a dominating string check and resumes with content equality', () => {
  const source = `
    var visits = 0;
    function tag(s) {
      visits++;
      if (s === 'div') return 1;
      if ('表' === s) return 2;
      if (s === '') return 3;
      return 4;
    }
    function bypass(s, first) {
      if (first && s === 'div') return 1;
      return s === 'span' ? 2 : 3;
    }
    for (var i = 0; i < ${HOT}; i++) {
      tag('span');
      bypass('span', true);
    }
  `;
  const compile = (text: string) => translate(compileSource(text).program).module;
  const profile = recordProfile(compile(source), { write: () => {} });
  const p = compileWhole(compile(source + `
    visits = 0;
    var prefix = 'di';
    console.log(tag('div'), tag('表'), tag(''), tag(prefix + 'v'), tag(42), tag(null), visits);
    console.log(bypass('sp' + 'an', false), bypass(42, false));
  `), { profile });
  assert.deepEqual([...p.rejected], []);
  const ops = p.tjs.fn('tag').values();
  assert.equal(ops.filter(v => v.kind === 'check_internalized_string').length, 1);
  assert.equal(ops.filter(v => v.kind === 'string_identity').length, 3);
  const result = runWhole(p, NO_NATIVE ? 'wasm' : 'native');
  assert.equal(result.code, 0);
  assert.equal(result.stdout, '1 2 3 1 4 4 6\n2 3\n');
});
