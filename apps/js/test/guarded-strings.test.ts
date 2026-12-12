import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileSource, compileWhole, runWhole, translate } from '../src/index.ts';

test('one returning guard shares a subject after cleanup, with an unchanged content fallback', () => {
  const source = `
    var reads = 0, cleanup = 0, tests = 0;
    function tag(o) {
      var s;
      try { s = o.tag; } catch (e) { return e; } finally { cleanup++; }
      switch (s) {
        case "div": return 1;
        case "span": return 2;
        case "表": return 3;
        default: return 4;
      }
    }
    function effect(x) {
      try { tests++; } catch(e) { return 0; }
      switch(x) { case "a": return 1; case (++tests, "b"): return 2; default: return 3; }
    }
    var prefix = "di";
    var getter = { get tag() { reads++; return prefix + "v"; } };
    console.log(tag({tag:"div"}), tag({tag:"span"}), tag({tag:"表"}), tag(getter));
    console.log(tag({tag:42}), tag({tag:null}), tag({tag:"unknown"}), tag({get tag(){ throw 7; }}));
    console.log(reads, cleanup, effect("a"), effect("b"), tests);
  `;
  const input = compileSource(source);
  assert.deepEqual(input.refused, []);
  const p = compileWhole(translate(input.program).module, { ssrExperiments: ['strings'] });
  assert.deepEqual([...p.rejected], []);
  assert.equal(p.ssrSelections?.strings, 1);
  p.tjs.apply(tk.std.verifySSA);
  const kinds = (name: string, kind: string) => (p.tjs.fn(name).values() as AnyValue[]).filter(v => v.kind === kind);
  assert.equal(kinds('tag', 'branch_internalized').length, 1);
  assert.equal(kinds('tag', 'string_identity').length, 3);
  assert.equal(kinds('tag', 'generic_compare').length, 3);
  assert.equal(kinds('effect', 'branch_internalized').length, 0);
  const got = runWhole(p, 'native');
  assert.equal(got.code, 0, got.stderr);
  assert.equal(got.stdout, execFileSync(process.execPath, ['-e', source], { encoding: 'utf8' }));
});
