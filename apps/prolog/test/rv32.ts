// RISC-V code on the emulator against Wasm and the book's machine, and its cycles. Not a part of npm test:
// npm run -s rv32 -w apps/prolog
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answers, compile, engines, optimize, Uncaught } from '../src/index.ts';
import type { Compiled, Options } from '../src/index.ts';
import { rv32, rv32Model } from '../src/rv32.ts';
import { PROGRAMS } from '../bench/programs.mjs';
import { ask, MANY } from './conform.ts';
import { compare, compareGoals } from './random.ts';
import { load, text } from './reference.ts';
import { besideTextbook, run } from './tables.ts';
import { compareWaiting } from './waiting.ts';

const small: Options = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18 };
const names = Object.keys(PROGRAMS).filter(name => name !== 'tak');                        // minutes on the emulator
const build = (name: string, options: Options, optimized = true): Compiled => {
  const { clauses, goals } = load(PROGRAMS[name].p, PROGRAMS[name].q), c = compile(clauses, goals, { ...small, ...options });
  if (optimized) optimize(c);
  return c;
};
engines.rv32 = rv32;

for (const name of names) test(`${name}: all answers of Wasm, in order`, () => {
  for (const optimized of [false, true]) {
    const c = build(name, {}, optimized), want = answers(c, engines.wasm({ ...c.program, ir: c.program.ir.clone() }, c.at.end)).map(text);
    for (let twice = 0; twice < 2; twice++) assert.deepEqual(answers(c, rv32(c.program, c.at.end)).map(text), want);         // the program stays as it was
  }
});

test('100 random programs: the answers of the book\'s machine', () => {
  const { compared, skipped } = compare('rv32', 4, 100);
  assert.ok(compared > 90, JSON.stringify({ compared, skipped }));
});

test('50 random programs with goals that are terms: the answers and errors of the book\'s complete system', () => {
  const { compared, errors } = compareGoals('rv32', 5, 50);
  assert.ok(compared > 45 && errors > 5, `only ${compared} compared, ${errors} errors`);
});

test('arguments that have no register', () => {
  assert.deepEqual(ask(MANY.program, MANY.goals, { engine: rv32 }), ask(MANY.program, MANY.goals));
});

test('random programs with tables, and with goals that wait, beside the book; and both in one program', () => {
  const { questions, rows } = besideTextbook(21, 6, [{ engine: 'rv32' as 'wasm' }]), { compared, left } = compareWaiting('rv32', 22, 20);
  assert(questions > 30 && rows > 200 && compared > 15 && left > 10, JSON.stringify({ questions, rows, compared, left }));
  const both = `:- table on/1, open/2.
    edge(a, b). edge(b, c). edge(c, a). edge(c, d).   on(X) :- freeze(Z, on(Z)), on(Z), edge(Z, X).   on(a).   open(X, Y) :- dif(X, Y).
    question(on, X, on(X)).   question(caller, X, ( dif(X, a), on(X) )).   question(open, x, open(_, 1)).\n`;
  assert.deepEqual([...run(both, { engine: 'rv32' as 'wasm' }).rows], [...run(both).rows]);
});

test('a full area is an error of the program', () => {
  const { clauses, goals } = load('grow(L) :- grow([a|L]).', 'grow([])'), c = compile(clauses, goals, small);
  assert.throws(() => answers(c, rv32(c.program, c.at.end)), (x: unknown) => x instanceof Uncaught && text([x.term]) === 'error(resource_error(memory),_0)');
});

test('cycles of the second run on the ESP32-P4', () => {
  const rows = names.filter(name => name !== 'queens' && name !== 'zebra').map(name => {       // a million cycles and more
    const [argument, global] = (['argument', 'global'] as const).map(heapTop => {
      const c = build(name, { heapTop }), e = rv32Model(c.program);
      assert.equal(e.start(), 1);
      const warm = e.cycles();
      assert.equal(e.start(), 1);
      return { cycles: Math.round(e.cycles() - warm).toLocaleString('en-US'), bytes: e.codeBytes.toLocaleString('en-US') };
    });
    return `| ${name} | ${argument.cycles} | ${global.cycles} | ${argument.bytes} B |`;
  });
  console.log(["| Program | Cycles, heapTop 'argument' | Cycles, heapTop 'global' | Code |", '|---|---:|---:|---:|', ...rows].join('\n'));
});
