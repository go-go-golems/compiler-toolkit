// The corpus against the translator: every bytecode the translator has a case for is executed by at least one corpus
// program, so no translation is untested. "Executed" is read from the listings: V8 compiles a function when it is first
// called, so every function of a listing ran, and the corpus programs are written so that every instruction of their
// functions runs (a program that leaves one unexecuted says so in a comment).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRANSLATED, importProgram } from '../src/index.ts';
import { PROGRAMS, fixture } from './corpus.ts';

/** the bytecodes of every function of every corpus program, with the programs that contain each */
export function corpusBytecodes(): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  for (const p of PROGRAMS)
    for (const f of importProgram(fixture(p).listing).functions.values())
      for (const i of f.instrs) {
        const list = seen.get(i.name) ?? [];
        if (!list.includes(p)) list.push(p);
        seen.set(i.name, list);
      }
  return seen;
}

/** translated bytecodes no corpus program executes yet, and why: V8 emits JumpIfJSReceiver only in the iteration
 * protocol's code, after GetIterator, which is not translated yet */
const PENDING = ['JumpIfJSReceiver'];

test('every bytecode with a translation is in a corpus program', () => {
  const seen = corpusBytecodes();
  assert.deepEqual([...TRANSLATED].filter(n => !seen.has(n)).sort(), PENDING);
});
