// check.ts — one random query through every stage of the compiler, each compared with the one before. The first is the
// plan as it was bound, run one row at a time. Used by stages.test.ts with a few hundred queries and by fuzz.ts with
// as many as you like.
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import { bind } from '../src/bind.ts';
import { ask } from '../src/index.ts';
import type { Database, RunOptions } from '../src/index.ts';
import { cut } from '../src/cut.ts';
import { late } from '../src/late.ts';
import { lower } from '../src/lower.ts';
import { store } from '../src/memory.ts';
import { toMid } from '../src/mid.ts';
import { SqlError } from '../src/model.ts';
import type { Value } from '../src/model.ts';
import { parse } from '../src/parser.ts';
import { runPlan } from '../src/plan.ts';
import { runRows } from '../src/rows.ts';
import { ANSWERS, answer, asking, drive, problem, random, sqlite } from './support.ts';

export interface Checked {
  readonly sql: string;
  /** what was compared with SQLite, too */
  readonly sqlite: boolean;
  /** different questions: as bound, and after the passes that save calls */
  readonly calls: number;
  readonly fewer: number;
  /** a loop asks for all its rows before the next one starts, so it can be more than is needed */
  readonly eager: boolean;
}
const text = (x: unknown) => JSON.stringify(x, (_, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v));
const bag = (rows: readonly unknown[]) => rows.map(text).sort().join('\n');
const set = (keys: Iterable<string>) => [...keys].sort().join('\n');
const close = (a: Value, b: Value) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));

/** null if the query is one that the compiler refuses with an SqlError */
export function check(seed: number, stages: 'plans' | 'all' = 'all'): Checked | null {
  const r = random(seed), { facts, q } = problem(r);
  const fail = (what: string, a?: unknown, b?: unknown): never => { throw new Error(`seed ${seed}: ${what}\n${q.sql}${a === undefined ? '' : `\n${text(a)}\n${text(b)}`}`); };
  let plan;
  try {
    plan = bind(parse(q.sql), facts.catalog, q.sql);
  } catch (e) {
    if (e instanceof SqlError) return null;
    throw e;
  }
  const first = asking(), rows = runPlan(plan, { data: facts.data, ...first });

  // the meaning, where SQL says exactly which rows there are
  let comparable = q.definite && q.portable, theirs: Value[][] = [];
  if (comparable) {
    try {
      theirs = sqlite(facts)(q.sql);
    } catch (e) {
      // SQLite takes a number that a subquery gives for the number of a column
      if (!/term out of range/.test((e as Error).message)) throw e;
      comparable = false;
    }
  }
  if (comparable) {
    const plain = (all: readonly (readonly Value[])[]) => all.map(row => row.map(v => (typeof v === 'boolean' ? Number(v) : v)));
    const sorted = (all: readonly (readonly Value[])[]) => [...all].sort((a, b) => { for (let i = 0; i < a.length; i++) if (!close(a[i], b[i])) return a[i] === null ? -1 : b[i] === null ? 1 : a[i]! < b[i]! ? -1 : 1; return 0; });
    const same = (a: readonly (readonly Value[])[], b: readonly (readonly Value[])[]) => a.length === b.length && a.every((row, i) => row.every((v, k) => close(v, b[i][k])));
    const ours = plain(rows);
    if (!same(sorted(ours), sorted(theirs)) || (q.ordered && !same(ours, theirs))) fail('SQLite gives something else', ours, theirs);
  }

  // the passes that save calls: the same rows, and never more calls. For MIN and MAX they can change the order of groups,
  // and with it which groups a LIMIT without ORDER BY shows
  const saved = plan.clone().apply(late), second = asking(), lateRows = runPlan(saved, { data: facts.data, ...second });
  const reordered = / (min|max)\(/.test(q.sql), compare = !reordered ? text : q.definite ? bag : (all: readonly unknown[]) => String(all.length);
  if (compare(rows) !== compare(lateRows)) fail('the passes change the rows', rows, lateRows);
  if (second.asked.size > first.asked.size) fail(`the passes ask ${second.asked.size} questions instead of ${first.asked.size}`);
  const result: Checked = { sql: q.sql, sqlite: comparable, calls: first.asked.size, fewer: second.asked.size, eager: false };
  if (stages === 'plans') return result;

  // one row at a time, then cut in pieces with the answers in random orders: the same rows, and the same questions
  const one = lower(saved), eager = one.meta.eager === true, whole = runRows(one, facts.data, answer);
  const needed = eager ? whole.asked : [...second.asked.keys()];
  if (text(whole.rows) !== text(lateRows)) fail('one row at a time gives other rows', whole.rows, lateRows);
  if (set(whole.asked) !== set(needed)) fail('one row at a time asks other questions', whole.asked, needed);
  for (const k of second.asked.keys()) if (!whole.asked.includes(k)) fail(`one row at a time does not ask ${k}`);
  const pieces = lower(saved).apply(cut);
  for (let i = 0; i < 5; i++) {
    const run = runRows(pieces, facts.data, answer, r.below);
    if (text(run.rows) !== text(lateRows)) fail('the pieces give other rows', run.rows, lateRows);
    if (set(run.asked) !== set(needed)) fail('the pieces ask other questions', run.asked, needed);
  }

  // WebAssembly: exactly those questions, each once. Looking ahead may ask more. Rows never change. Compiling takes much
  // longer than running, so each program runs many times, each time with answers in another order.
  const storage = store(facts.catalog.tables.values(), facts.data), code = toMid(pieces, storage);
  code.program.ir.apply(verifyMid as never);
  mid.standard.run(code.program.ir);
  const module = new WebAssembly.Module(wasmBinary(code.program) as BufferSource);
  for (let i = 0; i < 24; i++) {
    const how = i < 10 ? { restore: i % 2 === 1 } : { restore: i % 4 === 3, ahead: 1 + r.below(12) };
    const run = drive(code, module, storage, r, how), name = `WebAssembly ${text(how)}`;
    if (text(run.rows) !== text(lateRows)) fail(`${name} gives other rows`, run.rows, lateRows);
    if (!('ahead' in how)) {
      if (set(run.asked) !== set(needed)) fail(`${name} asks other questions`, run.asked, needed);
    } else for (const k of needed) if (!run.asked.includes(k)) fail(`${name} does not ask ${k}`);
  }
  return { ...result, eager };
}

/**
 * A random query in the engine, with functions that take a random time: batches or single calls, any number at once,
 * paused now and then, or saved and continued in another database, each time with another look-ahead.
 */
export async function checkRun(seed: number): Promise<{ readonly calls: number; readonly saves: number } | null> {
  const r = random(seed), { facts, q } = problem(r);
  const wait = () => (r.chance(30) ? Promise.resolve() : new Promise(done => { if (r.chance(50)) setImmediate(done); else setTimeout(done, r.below(4)); }));
  const make = (): Database => {
    const db = ask.database();
    for (const t of facts.catalog.tables.values()) db.table(t.name, Object.fromEntries(t.columns.map(c => [c.name, c.type])), facts.data.get(t.name)!);
    for (const { name, args, returns, cost, holds } of facts.catalog.functions.values()) {
      const about = { args, returns, cost, holds, atOnce: 1 + r.below(5) };
      if (r.chance(50)) db.function(name, { ...about, call: async (...xs: Value[]) => { await wait(); return ANSWERS[name](...xs); } });
      else db.function(name, { ...about, batchSize: 1 + r.below(6), batch: async all => { await wait(); return all.map(xs => ANSWERS[name](...xs)); } });
    }
    return db;
  };
  const options = (): RunOptions => ({ lookAhead: r.pick([0, 0, 'likely', 1 + r.below(12)]) });
  let run;
  try {
    run = make().query(q.sql).start(options());
  } catch (e) {
    if (e instanceof SqlError) return null;
    throw e;
  }
  const plan = bind(parse(q.sql), facts.catalog, q.sql).apply(late), second = asking(), expected = text(runPlan(plan, { data: facts.data, ...second }));
  let calls = 0, saves = 0;
  while (run.state !== 'finished') {
    for (let n = r.below(8); n > 0; n--) await wait();
    if (r.chance(60)) run.pause({ now: r.chance(50) });
    if (r.chance(50) && run.state !== 'failed') {
      const saved = run.save();
      run.pause({ now: true });
      calls += run.counts.answers;
      saves++;
      run = make().resume(saved, options());
    } else run.resume();
    if (saves > 6 || r.chance(20)) await run.idle();
    if (run.state === 'failed') throw new Error(`seed ${seed}: ${String((run.error as Error).stack)}\n${q.sql}`);
  }
  const { columns } = run.query, rows = text(run.rows().map(row => columns.map(c => row[c])));
  if (new Set(columns).size === columns.length && rows !== expected) throw new Error(`seed ${seed}: the engine gives other rows\n${q.sql}\n${rows}\n${expected}`);
  return { calls: calls + run.counts.answers, saves };
}
