// The trial of D5: is it right on programs that its own comparison does not contain, and where does its work go?
// From the repository root: node --conditions=ctk-source <this file> [the worktree with the trials, ../logic-trials unless given]
import { resolve } from 'node:path';
import { inputs, numbers, print, random } from '../../../../../../apps/datalog/test/random.ts';
import type { Edit } from '../../../../../../apps/datalog/test/random.ts';
import { datalog as app } from '../../../../../../apps/datalog/src/index.ts';
const at = resolve(process.argv[2] ?? '../logic-trials'), load = (file: string) => import(`${at}/apps/datalog/src/${file}.ts`) as Promise<any>;
const { datalog } = await load('index'), { tupleKey } = await load('relation');
const sorted = (rows: Iterable<readonly any[]>) => Array.from(rows, row => tupleKey(row)).sort().join(' ');
const deltaFirst = datalog.strategy('delta first', (c: any) => c.view === 'delta' ? Infinity : c.key.length + (c.key.length && c.atom.predicate.input ? .5 : 0));
const compile = (text: string, strategy = deltaFirst) => datalog.compiler(text, inputs).set('strategy', strategy).get('program');
// The trial does not notice a program without an end. So our app evaluates each version first, and says whether there is a result.
const ends = (text: string) => { try { app.open(app.compiler(text, inputs).get('program')); return true; } catch { return false; } };
const keyOf = ({ name, row }: Edit) => name + tupleKey(row);

console.log('1. random programs of our generator, batches with removals: the updated database of the trial beside a new one of the trial');
for (const features of [{}, { not: true }, { best: true }, { not: true, best: true }]) {
  const r = random(5), done: Record<string, number> = { programs: 0, refused: 0, batches: 0, repairs: 0, 'wrong rows': 0, 'wrong changes': 0, 'wrong count': 0, 'peak below rows': 0, 'fails, but a new one does not': 0 };
  let example = '';
  for (let i = 0; i < 300; i++) {
    const { rules, facts, constants } = r.program(features), open = (facts: Iterable<Edit>) => datalog.open(compile(print(facts) + rules));
    let now = new Map(facts.map(f => [keyOf(f), f])), db: any, before: any;
    if (!ends(print(facts) + rules)) { done.refused++; continue; }
    try { db = open(facts); before = open(facts); } catch { done.refused++; continue; }
    done.programs++;
    const names = [...rules.matchAll(/^([a-z]+)\(/gm)].map(m => m[1]);
    for (let k = 0; k < 5; k++) {
      const known = [...now.values()], out = r.list(1 + r.int(3), () => r.pick(known)), add = r.batch(constants, { rows: 2 });
      now = new Map(now);
      for (const e of out) now.delete(keyOf(e));
      for (const e of add) now.set(keyOf(e), e);
      if (!ends(print(now.values()) + rules)) break;
      let fresh: any;
      try { fresh = open(now.values()); } catch { break; }
      try { db.apply((b: any) => { for (const { name, row } of out) b.remove(name, ...row); for (const { name, row } of add) b.insert(name, ...row); }); }
      catch (error) { done['fails, but a new one does not']++; example ||= String(error); break; }
      done.batches++;
      done.repairs += db.report.components.filter((c: any) => c.mode === 'repair').length;
      const wrong = names.filter(n => sorted(db.relation(n).rows()) !== sorted(fresh.relation(n).rows()));
      if (wrong.length) { done['wrong rows']++; break; }
      const net = (a: any, b: any, n: string) => { const has = new Set(Array.from(b.relation(n).rows(), row => tupleKey(row as any))); return sorted(a.relation(n).rows().filter((row: any) => !has.has(tupleKey(row)))); };
      if (names.some(n => sorted(db.changes(n).added) !== net(fresh, before, n) || sorted(db.changes(n).removed) !== net(before, fresh, n))) done['wrong changes']++;
      if (db.report.rows !== fresh.report.rows) done['wrong count']++;
      if (db.report.peakLiveRows < db.report.rows) done['peak below rows']++;
      before = fresh;
    }
  }
  console.log(' ', JSON.stringify(features), JSON.stringify(done), example);
}

const RULES = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).', PAIRS = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), path(Y,Z).';
const time = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t; };
console.log('\n2. the middle edge of a chain, by height and by starting again');
for (const [name, rules, n] of [['one recursive goal', RULES, 400], ['two recursive goals', PAIRS, 120]] as const) {
  const edges = Array.from({ length: n }, (_, i) => [`n${i}`, `n${i + 1}`]), p = compile(edges.map(e => `edge(${e}).`).join('') + rules);
  const [a, b] = [datalog.open(p), datalog.open(p)]; b.removal = 'restart';
  const [ta, tb] = [a, b].map(db => time(() => db.apply((x: any) => x.remove('edge', ...edges[n / 2])))), work = (db: any) => db.report.components[0];
  console.log(`  ${name}, ${n} edges: by height ${ta.toFixed(0)} ms, ${work(a).attempts} matches, ${work(a).visited} rows read; again ${tb.toFixed(0)} ms, ${work(b).attempts} matches, ${work(b).visited} rows read; ${a.changes('path').removed.length} paths lost`);
}
console.log('\n3. one edge less, 400 nodes, 800 edges, ten removals: matches and rows read with three strategies');
{
  const next = numbers(1), edges = new Set<string>(), node = () => 'n' + Math.floor(next() * 400);
  while (edges.size < 800) { const a = node(), b = node(); if (a !== b) edges.add(a + ',' + b); }
  for (const strategy of [datalog.strategies.source, datalog.strategies.indexed, deltaFirst]) {
    const db = datalog.open(compile([...edges].map(e => `edge(${e}).`).join('') + RULES, strategy)), list = [...edges];
    let attempts = 0, visited = 0, ms = 0;
    for (let k = 0; k < 10; k++) { ms += time(() => db.apply((x: any) => x.remove('edge', ...list[k * 7].split(',')))); attempts += db.report.components[0].attempts; visited += db.report.components[0].visited; }
    console.log(`  ${strategy.name.padEnd(12)} ${attempts / 10} matches, ${visited / 10} rows read, ${(ms / 10).toFixed(1)} ms for each`);
  }
}
