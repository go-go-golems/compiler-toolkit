// The corpus against the translator: every bytecode the translator has a case for is executed by at least one corpus
// program, so no translation is untested. "Executed" is read from the listings: V8 compiles a function when it is first
// called, so every function of a listing ran, and the corpus programs are written so that every instruction of their
// functions runs (a program that leaves one unexecuted says so in a comment).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRANSLATED, importProgram, compileModules, ModuleSession, type Program } from '../src/index.ts';
import { PROGRAMS, fixture } from './corpus.ts';

/** the bytecodes of every function of every corpus program, with the programs that contain each */
export function corpusBytecodes(): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  function record(p: string, program: Program) {
    for (const f of program.functions.values())
      for (const i of f.instrs) {
        const list = seen.get(i.name) ?? [];
        if (!list.includes(p)) list.push(p);
        seen.set(i.name, list);
      }
  }
  for (const p of PROGRAMS) record(p, importProgram(fixture(p).listing));

  // Script captures have neither module linkage nor the source compiler's
  // template records. Exercise both in a linked module before counting it.
  const pkg = compileModules('tag.mjs', {
    'tag.mjs': 'import { raw } from "strings"; export default raw`value ${42}`',
  });
  const session = new ModuleSession(pkg, { libraries: { strings: { raw: String.raw } } });
  assert.equal(session.run().default, 'value 42');
  record(pkg.entry, pkg.program);
  return seen;
}

test('every bytecode with a translation is in a corpus program', () => {
  const seen = corpusBytecodes();
  assert.deepEqual([...TRANSLATED].filter(n => !seen.has(n)).sort(), []);
});
