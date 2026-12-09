// generic-tjs.test.ts — generic versions in tjs, on the toolkit's interpreter, against the ign interpreter (generic.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { importProgram, speculateGeneric, translate } from '../src/index.ts';
import { PROGRAMS, fixture } from './corpus.ts';
import { COVERAGE, references, runTjs, same, show } from './generic.ts';

test('generic versions in tjs give what the ign interpreter gives, for any arguments of the number world', () => {
  let functions = 0;
  let inputs = 0;
  for (const program of PROGRAMS) {
    const { tjs } = speculateGeneric(translate(importProgram(fixture(program).listing, fixture(program).source)).module);
    tjs.apply(tk.std.verifySSA);
    functions += tjs.fns.length;
    for (const { name, args, want } of references(program, tjs, 0x40, 60)) {
      inputs++;
      const got = runTjs(tjs, name, args);
      assert.ok(same(got, want), `${program} ${name}(${show(args)}): tjs ${String(got)}, the interpreter ${String(want)}`);
    }
  }
  if (process.env.CTK_JS_COVERAGE) console.log(`tjs against ign: ${functions} generic versions, ${inputs} inputs`);
  assert.equal(functions, COVERAGE.generic);
  assert.ok(inputs > 5000, `${inputs} inputs`);
});

