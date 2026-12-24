// Garbage collection.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answers, compile, engines, prolog } from '../src/index.ts';
import type { Compiled, Options } from '../src/index.ts';
import { PROGRAMS } from '../bench/programs.mjs';
import { watched } from './collector.ts';
import type { Seen } from './collector.ts';
import { small } from './conform.ts';
import { load, text } from './reference.ts';

const open = (program: string, goal: string, options: Options = {}): Compiled => prolog.open(program, { compile: { ...small, ...options } }).compile(goal);
/** the example of the design: the first clause of pick/3 leaves garbage, a choice point, and variables that got a value behind it */
const EXAMPLE = `go(Z) :- swap(p(1, 2), X), swap(X, Y), pick(Y, _, Z).
  swap(p(A, B), p(B, A)).
  pick(Y, K, Z) :- K = tried(Y), Z = r(V), step, end(Y, V).
  pick(_, K, Z) :- K = none, Z = K.
  step.  end(Y, Y).`;

test('the words that the code behind a table slot reads', () => {
  const c = open(EXAMPLE, 'go(Z)'), m = engines.wasm(c.program, c.at.end).memory(), word = (a: number) => m.getInt32(a, true), at = (slot: number) => word(c.at.info + 4 * slot);
  const record = (a: number) => { const out: number[] = []; for (let q = a; q && (q === a || word(q)); q += 4) out.push(word(q)); return out; };
  assert.deepEqual(Object.fromEntries(c.names.slots.map((name, slot) => [name, record(at(slot))])), {
    'go/1 1.1': [0, 4, 8],                                // Z and X
    'go/1 1.2': [0, 4, 12],                               // Z and Y. Nobody reads X at E - 8 any more
    'pick/3 1.1': [0, 4, 8],
    'pick/3 or 2 #0': [12, 8, 12],                        // three arguments, and of these K and Z
    $answer: [0], $no_more: [],
  });
  const [first, , third] = c.names.slots.map((_, slot) => at(slot));
  assert.equal(first, third);
});

/** the answers of a program whose collections are all compared with the host's collector */
const compared = (c: Compiled, most = 100) => { const seen: Seen = { collections: 0, cells: 0, kept: 0 }; return { found: answers(c, watched(c, seen), most).map(text), seen }; };

test('the marked cells are those that a walk on the host\'s side finds, in the programs of the benchmark', () => {
  for (const [name, { p, q }] of Object.entries(PROGRAMS)) for (const heapTop of ['argument', 'global'] as const) {
    const { clauses, goals, machine, vars } = load(p, q), want: string[] = [];
    while (machine.next()) want.push(text(machine.values(vars)));
    // A collection at every call would be 60,000 of them for tak.
    const rare: Record<string, number> = { tak: 1000, queens: 5, zebra: 50 }, how: Options = rare[name] ? { first: rare[name] } : { collect: 'stress' };
    const { found, seen } = compared(compile(clauses, goals, { heapBytes: 1 << 23, envBytes: 1 << 18, choiceBytes: 1 << 18, heapTop, watch: true, ...how }));
    assert.deepEqual(found, want, name);
    assert.ok(seen.collections > 1, `${name}: ${seen.collections}`);
  }
});
