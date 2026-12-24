// The tables of a run, looked at from outside: everything that has to hold for their words whenever the run stops (Sections 5
// and 14 of the guide in CTK-PROLOG-004). And random programs with tables.
import assert from 'node:assert/strict';
import { engines, naming, optimize, prolog, readGoal, solutions, writeq } from '../src/index.ts';
import type { Compiled, Engine, Options, Term } from '../src/index.ts';
import { BAR, cmp, CUT, IMM, LIS, STR, variable } from '../src/cells.ts';
import { args, keyOf } from '../src/clauses.ts';
import { TABLES } from '../src/machine.ts';
import { HASHED, ROW, STATE, TABLE, WAIT } from '../src/tables.ts';
import { small } from './conform.ts';
import { numbers } from './random.ts';
import { Tabling } from './reference.ts';
import { contents } from './store.ts';

/** `records`: variables with goals in the goals that wait for the table */
export interface Table { goal: string; state: 'open' | 'complete'; rows: string[]; waiting: number; records: number }
export interface Tables {
  tables: Table[];
  /** goals that began to wait, rows that were handed to them, goals that were brought back, goals that were looked at for that */
  waits: number; handed: number; brought: number; steps: number;
  /** bytes of all used blocks */
  used: number;
  /** open tables */
  open: number;
  /** tables that are forgotten and may still be read */
  old: number;
}
/** Read all tables, and throw if something is wrong. */
export function tablesOf(compiled: Compiled, engine: Engine): Tables {
  const { at, symbols } = compiled, dv = engine.memory(), word = (a: number) => dv.getInt32(a, true), its = (name: keyof typeof TABLES) => word(at.tables + TABLES[name]);
  const blocks = new Set<number>(), block = (x: number, what: string) => { assert(x >= at.store && x < at.readers && !blocks.has(x), `${what} at ${x}`); blocks.add(x); return x + (word(x) & ~1); };
  /** a term in the block that ends at `end` */
  const term = (cell: number, from: number, end: number): Term => {
    if ((cell & 15) === BAR && cell !== CUT) { assert((cell >>> 4) * 4 < at.heap, 'a question or a row has a variable with goals'); return variable(`#${(cell >>> 4) - 1}`); }
    if ((cell & 3) === IMM) { const t = symbols.read(dv, cell); return t; }
    const a = cell & ~3, tag = cell & 3;
    assert(tag !== 0, 'a variable in a table is a number');
    assert(a >= from && a < end, 'a term in a table leads out of its block');
    if (tag === LIS) return cmp('.', term(word(a), from, end), term(word(a + 4), from, end));
    assert.equal(tag, STR);
    const functor = word(a), { name, arity } = symbols.names[functor >>> 12];
    assert.equal(functor >>> 4 & 255, arity);
    return cmp(name as string, ...Array.from({ length: arity }, (_, i) => term(word(a + 4 + 4 * i), from, end)));
  };
  /** the things in a hash table, each in its bucket, and the block of the buckets */
  const hashed = (d: number, what: string): Set<number> => {
    const out = new Set<number>(), first = word(d + HASHED.buckets), mask = word(d + HASHED.mask);
    if (mask) block(first - 8, `the buckets of ${what}`); else assert.equal(first, d + HASHED.one);
    for (let i = 0; i <= mask; i++) for (let x = word(first + 4 * i); x; x = word(x + TABLE.chain)) { const h = word(x + TABLE.hash); assert(!out.has(x)); assert.equal((h ^ h >>> 16) & mask, i, `a bucket of ${what}`); out.add(x); }
    assert.equal(word(d + HASHED.count), out.size, `the number of ${what}`);
    return out;
  };
  const text = (t: Term) => writeq(t), all = hashed(at.tables + TABLES.goals, 'questions'), questions = new Set<string>(), agenda = new Set<number>(), open: number[] = [], out: Table[] = [];
  for (let x = its('agenda'); x !== 1; x = word(x + TABLE.agenda)) { assert(!agenda.has(x)); agenda.add(x); }
  for (let x = its('open'); x; x = word(x + TABLE.below)) open.unshift(x);
  open.forEach((x, i) => { assert(all.has(x), 'an open table is known'); assert.equal(word(x + TABLE.state), STATE.open); assert.equal(word(x + TABLE.order), i + 1); });
  for (const [name, link] of [['leader', TABLE.outer], ['running', TABLE.around]] as const) for (let x = its(name), before = Infinity; x; x = word(x + link)) { assert(open.includes(x) && word(x + TABLE.order) < before, `the list ${name}`); before = word(x + TABLE.order); }
  assert.equal(its('leader') === 0, open.length === 0, 'the oldest open table is in a group');
  const rowsOf = (t: number, goal: string): Set<number> => {
    const rows = new Set<number>();
    for (let r = word(t + TABLE.first); r; r = word(r + ROW.next)) { block(r, `a row of ${goal}`); rows.add(r); if (!word(r + ROW.next)) assert.equal(word(t + TABLE.end), r + ROW.next); }
    if (!rows.size) assert.equal(word(t + TABLE.end), t + TABLE.first);
    return rows;
  };
  const read = (t: number) => {
    const end = block(t, 'a table'), goal = text(term(word(t + TABLE.goal), t + TABLE.goal, end)), n = word(t + TABLE.vars), state = word(t + TABLE.state), rows = rowsOf(t, goal), isOpen = state === STATE.open;
    if (isOpen) assert.deepEqual(hashed(t + TABLE.rows, `rows of ${goal}`), rows); else assert.equal(word(t + TABLE.rows + HASHED.mask), 0);
    const list = [...rows].map(r => Array.from({ length: n }, (_, i) => text(term(word(r + ROW.cells + 4 * i), r + ROW.cells, r + (word(r) & ~1)))).join());
    assert.equal(new Set(list).size, list.length, `a row of ${goal} is there twice`);
    let waiting = 0, records = 0, turn = !agenda.has(t) || word(t + TABLE.turn) === 0;
    for (let w = word(t + TABLE.waiting), seen = false; w; w = word(w + WAIT.next), waiting++) {
      const end = block(w, `a goal that waits for ${goal}`), cursor = word(w + WAIT.cursor), into = word(w + WAIT.into), behind = word(cursor) !== 0;
      assert(cursor === t + TABLE.first || rows.has(cursor - ROW.next), 'a cursor stands at a row');
      assert(open.includes(into), 'a goal works for an open table');
      if (w === word(t + TABLE.turn)) seen = turn = true;
      if (behind) assert(agenda.has(t) && seen, `a goal that has not seen all rows of ${goal} will be found`);
      for (let a = w + WAIT.cells; a < end; a += 4) {
        const v = word(a), home = (v >>> 4) * 4;
        if ((v & 15) === BAR && home >= at.heap) { assert.equal(home, a, 'a variable with goals stands only in its own cell'); assert.equal(symbols.names[word(a - 4) >>> 12].name, '$woken'); records++; }
        assert((v & 3) === IMM || (v & ~3) >= w + WAIT.cells && (v & ~3) < end, 'a waiting goal leads out of its block');
      }
    }
    assert(turn, 'the turn is a goal that waits');
    if (!isOpen) assert.equal(waiting, 0, `nobody waits for ${goal}, which is complete`);
    return { goal, state: isOpen ? 'open' as const : 'complete' as const, rows: list, waiting, records };
  };
  for (const t of all) { const x = read(t); assert(!questions.has(x.goal), `two tables for ${x.goal}`); questions.add(x.goal); out.push(x); }
  let old = 0;
  for (let t = its('old'); t; t = word(t + TABLE.chain), old++) { assert.equal(word(t + TABLE.state), STATE.old); read(t); }
  for (const x of agenda) assert(open.includes(x), 'only open tables are on the agenda');
  const { used } = contents(compiled, engine, blocks);
  return { tables: out, open: open.length, old, used, waits: its('waits'), handed: its('handed'), brought: its('brought'), steps: its('steps') };
}

export interface Question { goal: string; show: string }
/**
 * Programs with three tabled predicates, p/2, q/2 and s/1, and one without tables, u/2, that call each other in every way. What a
 * goal answers does not depend on the order in which rows are found: a condition and a negation look only whether there is an answer,
 * and no catch/3 takes the error incomplete_table, which depends on what is in the tables already.
 */
export function random(next: () => number, i: number): { program: string; questions: Question[] } {
  const int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]): T => xs[int(xs.length)], constant = () => pick(['a', 'b', 'c']);
  let free = 'u';                                         // u/2 calls the others, and not itself: that would not end
  const call = (): string => { const [x, y] = [pick(['X', 'Y', 'Z']), pick(['X', 'Y', 'Z', 'Y', constant()])]; return pick([`p(${x}, ${y})`, `q(${x}, ${y})`, `p(${x}, ${y})`, `q(${x}, ${y})`, `s(${x})`, `${free}(${x}, ${y})`]); };
  const fact = () => pick(['e(X, Y)', 'e(X, Z)', 'e(Z, Y)', 'e(X, Y)', 'e(X, Z)', 'e(Z, Y)', 'f(X)', 'f(Y)', 'Y = X', `X = ${constant()}`, '( f(X), Y = [X] )', '( f(Z), X = h(Z) )', 'e(Y, X)']);
  const special = () => pick([() => `\\+ ${call()}`, () => `( ${call()} ; ${fact()} )`, () => `( ${call()} ; ${call()} )`, () => `( \\+ \\+ ${call()} -> ${call()} ; ${fact()} )`, () => `( f(X), ! ; ${call()} )`, () => 'X \\== Y', () => `catch(( ${call()}, ${fact()} ), error(type_error(_, _), _), fail)`,
    () => `findall(Z, ${call()}, ${pick(['[]', '[_|_]', '[_, _|_]'])})`, () => `call(( ${call()}, ${fact()} ))`, () => `once(( e(X, _), f(b) ))`, () => `\\+ ( ${call()}, ${call()} )`, () => `G = ${call()}, call(G)`, () => `call(p(X), Y)`]).call(undefined);
  const body = () => Array.from({ length: 1 + int(3) }, () => next() < .5 ? call() : next() < .75 ? fact() : special()).join(', ');
  const head = (name: string) => name === 's' ? pick(['s(X)', 's(X)', 's(h(X))', 's(Y)']) : `${name}(${pick(['X, Y', 'X, Y', 'X, Y', 'Y, X', 'X, X', 'X, _', `X, ${constant()}`])})`;
  const clauses = ['p', 'q', 's', 'u'].flatMap(name => { free = name === 'u' ? 'p' : 'u'; return Array.from({ length: 1 + int(3) }, (_, i) => `${head(name)} :- ${i || name === 'u' ? body() : fact()}.`); });
  const facts = ['a', 'b', 'c'].flatMap(x => ['a', 'b', 'c', 'd'].filter(() => next() < .5).map(y => `e(${x}, ${y}).`)), some = ['a', 'b', 'c'].filter(() => next() < .4).map(x => `f(${x}).`);
  const named = (text: string) => text.replace(/\b([pqsuef])\(/g, `$1${i}(`);
  const program = `:- table p${i}/2, q${i}/2, s${i}/1.\n${named([...clauses, ...facts, 'e(d, a).', ...some, 'f(d).'].join('\n'))}\n`;
  return { program, questions: [['q(a, Y)', 'Y'], ['p(X, X)', 'X'], ['( p(X, b), u(X, Y) )', 'X-Y'], ['p(X, Y)', 'X-Y'], ['s(X)', 'X'], ['( q(X, Y), \\+ p(Y, X) )', 'X-Y'], ['u(b, Y)', 'Y'], ['q(X, _)', 'X']].map(([goal, show]) => ({ goal: named(goal), show })) };
}
/** The answers of a goal from the textbook's machine, or why it has none. */
export function reference(program: string, { goal, show }: Question): string[] | 'refused' | 'stopped' {
  const { answers, end, error } = Tabling.solve(program, `findall(${show}, ( ${goal} ), L)`, { answers: 1, limit: 2e4 });
  if (end === 'error') { assert(error!.includes('incomplete_table'), error); return 'refused'; }
  return end === 'stopped' ? end : items(args(readGoal(answers[0]))[1]).map(nameless);
}
/** the elements of a list; what is no list is one element */
export const items = (t: Term): Term[] => { const out: Term[] = []; let x = t; for (; keyOf(x) === './2'; x = args(x)[1]) out.push(args(x)[0]); return keyOf(x) === '[]/0' ? out : [t]; };
/** A term as text, whose variables have names in the order in which they appear. */
export const nameless = (t: Term) => writeq(t, { name: naming() });
/** One program answers all questions. */
export const ASK = '\nask(K, L) :- question(K, V, G), catch(findall(V, G, L), error(E, _), L = E).\n';
export interface How { compile?: Options; engine?: 'mid' | 'wasm' | 'native'; plain?: boolean; goal?: string; every?: number }
/** The answers of a query, with a look at all tables after each one. */
export function run(program: string, { compile = {}, engine = 'wasm', plain, goal = 'ask(K, L)', every = 1 }: How = {}): { rows: Map<string, string[]>; answers: string[][]; looks: Tables[]; compiled: Compiled; engine: Engine } {
  const compiled = prolog.open(program + ASK, { compile: { ...small, storeBytes: 1 << 20, ...compile } }).compile(goal);
  if (!plain) optimize(compiled);
  const e = engines[engine](compiled.program, compiled.at.end), answers: string[][] = [], looks: Tables[] = [], rows = new Map<string, string[]>();
  for (const x of solutions(compiled, e)) { answers.push(x.map(nameless)); if (answers.length % every === 0) looks.push(tablesOf(compiled, e)); if (x.length === 2) rows.set(nameless(x[0]), items(x[1]).map(nameless)); }
  return { rows, answers, looks, compiled, engine: e };
}
/** optimized and not, on all engines, and with a collection at every call. With TK_CHECKS=1 all of them collect (`small`), which takes minutes on the interpreter */
export const ways: How[] = [{}, { engine: process.env['TK_CHECKS'] === '1' ? 'wasm' : 'mid', plain: true }, { engine: 'native', compile: { heapTop: 'global' } }, { compile: { collect: 'stress' } }];
export const sorted = (xs: Iterable<string>) => [...xs].sort();
/**
 * `count` random programs in one, whose questions have the same sets of answers as in the textbook's machine. A program that this
 * machine does not finish is left out. What one of the two refuses is not compared: that can depend on the order of the rows.
 */
export function besideTextbook(seed: number, count: number, hows: readonly How[]): { questions: number; refused: number; differ: number; rows: number } {
  const next = numbers(seed), programs = Array.from({ length: count }, (_, i) => random(next, i)), want = new Map<string, string[] | 'refused'>(), sum = { questions: 0, refused: 0, differ: 0, rows: 0 };
  const text = programs.map(({ program, questions }, i) => {
    const all = questions.map(q => reference(program, q));
    if (all.includes('stopped')) return '';
    return program + questions.map((q, k) => { want.set(`${i}-${k}`, all[k] as string[] | 'refused'); return `question(${i}-${k}, ${q.show}, ${q.goal}).\n`; }).join('');
  }).join('');
  for (const how of hows) {
    // In two programs of three the tables are kept from one question to the next.
    const { rows } = run(text, { ...how, goal: 'ask(K, L), ( ( K = _I-_, _I mod 3 =:= 0 ; K = _-7 ) -> abolish_all_tables ; true )' });
    assert.equal(rows.size, want.size);
    sum.questions += rows.size;
    for (const [key, found] of rows) {
      const w = want.get(key)!, no = !!found[0]?.startsWith('incomplete_table');
      if (no || w === 'refused') { sum.refused++; if (!no || w !== 'refused') sum.differ++; continue; }
      assert.deepEqual(sorted(found), sorted(w), `seed ${seed}, question ${key} of\n${programs[+key.split('-')[0]].program}`);
      sum.rows += w.length;
    }
  }
  return sum;
}
