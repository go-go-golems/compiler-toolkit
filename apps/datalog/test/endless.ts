// Is "improves without end" said exactly when it is true? Random groups of two best relations and a plain one that need
// each other, with weights of any sign, beside a naive evaluation that shares nothing with the app but its rules.
import assert from 'node:assert/strict';
import { datalog } from '../src/index.ts';
import type { Database, Program, Row } from '../src/index.ts';
import { instantiate } from '@go-go-golems/ctk-run';
import type { Batch } from '../src/batch.ts';
import { Constants } from '../src/constants.ts';
import { open, withMid } from '../src/mid.ts';
import type { LinearDatabase } from '../src/mid.ts';
import { tupleKey } from '../src/relation.ts';
import { random } from './random.ts';
import { sorted } from './reference.ts';

function group({ next, int, pick, list }: ReturnType<typeof random>) {
  const constants = ['a', 'b', 'c'].slice(0, 1 + int(3)), kind = pick(['min', 'max']), lines: string[] = [];
  for (let k = 2 + int(6); k--;) lines.push(`w(${pick(constants)},${pick(constants)},${int(9) - (kind === 'min' ? 2 : 6)}).`);
  for (let k = 1 + int(2); k--;) lines.push(`s(${pick(constants)},${int(5)}).`);
  lines.push(`${pick(['m', 'n'])}(X,${kind}(C)) :- s(X,C).`);
  for (let k = 3 + int(4); k--;) {
    const head = pick(['m', 'm', 'n', 'n', 'on']), values: string[] = [], body = list(1 + int(2), () => {
      const r = pick(['m', 'n', 'm', 'n', 'on']);
      if (r === 'on') return `on(${pick(['X', 'Y'])})`;
      values.push('V' + values.length);
      return `${r}(${pick(['X', 'Y'])},${values.at(-1)})`;
    });
    if (next() < .7) body.splice(int(body.length + 1), 0, 'w(X,Y,I)');
    const known = ['X', 'Y'].filter(v => body.some(g => g.includes(v)));
    const sum = [...values.filter(() => next() < .7), ...body.includes('w(X,Y,I)') && next() < .7 ? ['I'] : [], ...next() < .3 ? [String(int(5) - 2)] : []];
    lines.push(`${head}(${pick(known)}${head === 'on' ? '' : `,${kind}(${sum.length ? sum.join(' + ') : '1'})`}) :- ${body.join(', ')}.`);
  }
  return { source: lines.join('\n'), constants };
}
/**
 * All rows, or undefined if there is no end. Round n has the best of all derivations that are at most n deep. Without an
 * improving circle, a best derivation needs no key twice on a path on which the value is passed on, and none twice on a
 * path below a goal whose value is ignored. So twice as many rounds as keys are enough.
 */
function naive({ bound, plans }: Program, constants: number) {
  type Rows = Map<number, Map<string, Row>>;
  let all: Rows = new Map(bound.predicates.map(p => [p.id, new Map()]));
  const put = (to: Rows, id: number, row: Row, best?: string) => {
    const key = tupleKey(best ? row.slice(0, -1) : row), old = to.get(id)!.get(key);
    if (!old || best && (best === 'min' ? row.at(-1)! < old.at(-1)! : row.at(-1)! > old.at(-1)!)) to.get(id)!.set(key, row);
  };
  for (const { predicate, row } of bound.facts) put(all, predicate.id, row);
  for (const { component: { predicates, rules } } of plans) {
    const keys = predicates.reduce((n, p) => n + constants ** (p.aggregate ? p.arity - 1 : p.arity), 0), text = () => predicates.map(p => sorted(all.get(p.id)!.values()).join('|')).join('\n');
    for (let round = 0, before: string | undefined; before !== (before = text()); round++) {
      if (round > 2 * keys + 2) return;
      const then: Rows = new Map(all);
      for (const { id } of predicates) then.set(id, new Map());
      for (const { head, body, sum } of rules) {
        const visit = (k: number, slots: readonly any[]) => {
          const read = (x: any) => typeof x === 'number' ? slots[x] : x;
          if (k === body.length) {
            const result = slots.slice();
            if (sum) result[sum.slot] = sum.of.reduce((n: bigint, x) => n + read(x), 0n);
            put(then, head.predicate.id, head.args.map(x => typeof x === 'number' ? result[x] : x), head.predicate.aggregate);
          } else for (const row of all.get(body[k].predicate.id)!.values()) {
            const more = slots.slice();
            if (body[k].args.every((x, i) => typeof x !== 'number' ? x === row[i] : (more[x] ??= row[i]) === row[i])) visit(k + 1, more);
          }
        };
        visit(0, []);
      }
      all = then;
    }
  }
  return all;
}
export function endless(seed: number, programs: number) {
  const r = random(seed), done = { programs: 0, endless: 0, rows: 0 };
  for (let i = 0; i < programs; i++) {
    const { source, constants } = group(r), g = withMid(datalog.compiler(source), { rows: 4096 }), program = g.get('program'), want = naive(program, constants.length);
    done.programs++;
    const engines: (() => Database | LinearDatabase)[] = [() => datalog.open(program), () => open(g.get('mid'), { engine: 'mid' })];
    if (!want) for (const make of engines) assert.throws(make, /without end/, source);
    else for (const db of engines.map(make => make())) for (const p of program.bound.predicates) {
      const rows = sorted(want.get(p.id)!.values());
      done.rows += rows.length;
      assert.deepEqual(sorted(db.relation(p.name).rows()), rows, p.name + '\n' + source);
    }
    if (!want) done.endless++;
  }
  return done;
}
/**
 * The argument behind the check: each value is the sum of its origin's value and what the rule adds. In linear memory
 * both can be read. So every row of a graph is a test, and not only the newest one after 64 rounds.
 */
export function origins(seed: number, graphs: number) {
  const { int, list } = random(seed), done = { graphs: 0, rows: 0, 'with an origin': 0 };
  const lowered = withMid(datalog.compiler('m(X, min(C)) :- s(X, C). m(Y, min(C + W)) :- m(X, C), w(X, Y, W).'), { rows: 1024 }).get('mid');
  const { arity, rows, origins } = lowered.relations.find(r => r.name === 'm')!, words = new Constants(lowered.constants);
  for (let i = 0; i < graphs; i++) {
    const vm = instantiate(lowered.program), memory = vm.mem0().dv, nodes = 4 + int(12), edges = list(4 * nodes, () => [int(nodes), int(nodes), int(40)].map(BigInt));
    vm.invoke('begin', [1]);
    vm.invoke('insert s', [0n, 0n].map(v => words.word(v)));
    for (const e of edges) vm.invoke('insert w', e.map(v => words.word(v)));
    vm.invoke('update', [2 ** 31 - 1]);
    const row = (at: number) => list(arity, () => 0).map((_, k) => words.value(memory.getInt32(at + 4 * k, true)) as bigint);
    for (let r = vm.invoke('size of m', [])[0] as number; r--;) {
      const [y, value] = row(rows + 4 * arity * r), from = memory.getInt32(origins! + 4 * r, true);
      done.rows++;
      if (!from) { assert.deepEqual([y, value], [0n, 0n]); continue; }
      const [x, before] = row(from);
      assert.ok(edges.some(e => e[0] === x && e[1] === y && before + e[2] === value), `m(${y},${value}) does not come from m(${x},${before})`);
      done['with an origin']++;
    }
    done.graphs++;
  }
  return done;
}
/**
 * All distances of random graphs beside three loops, through batches that add edges, and then ones that also remove some.
 * A height for each node makes many weights negative, and leaves the length of every circle as it was: not below 0.
 */
export function shortest(seed: number, graphs: number) {
  const { int, list, pick } = random(seed), done = { graphs: 0, batches: 0, rows: 0, 'negative weights': 0, better: 0, removed: 0 };
  const compiled = (['min', 'max'] as const).map(best => withMid(datalog.compiler(
    `d(X, Y, ${best}(W)) :- w(X, Y, W). d(X, Z, ${best}(C + W)) :- d(X, Y, C), w(Y, Z, W).`, s => s.input('w', 3)), { rows: 16 }));
  for (let i = 0; i < graphs; i++) {
    const k = i % 2, sign = k ? -1 : 1, nodes = 3 + int(6), height = list(nodes, () => int(20)), now = new Map<string, readonly number[]>();
    const db = datalog.open(compiled[k].get('program')), linear = open(compiled[k].get('mid'), { engine: 'mid' });
    for (let batch = 0; batch < 8; batch++) {
      const added = list(1 + int(4), () => { const [a, b] = [int(nodes), int(nodes)]; return [a, b, int(10) + height[b] - height[a]]; });
      const removed = batch < 5 ? [] : list(1 + int(3), () => pick([...now.values()]));
      for (const e of removed) now.delete(e.join());
      for (const e of added) now.set(e.join(), e);
      const row = ([a, b, w]: readonly number[]) => [a, b, sign * w].map(BigInt);
      db.apply(b => { for (const e of removed) b.remove('w', ...row(e)); for (const e of added) b.insert('w', ...row(e)); });
      if (batch < 5) linear.apply(b => { for (const e of added) b.insert('w', ...row(e)); });
      const d = list(nodes, () => Array<number>(nodes).fill(Infinity));
      for (const [a, b, w] of now.values()) d[a][b] = Math.min(d[a][b], w);
      for (let v = 0; v < nodes; v++) for (let a = 0; a < nodes; a++) for (let b = 0; b < nodes; b++) d[a][b] = Math.min(d[a][b], d[a][v] + d[v][b]);
      const want = sorted(d.flatMap((to, a) => to.flatMap((w, b) => w === Infinity ? [] : [row([a, b, w])])));
      for (const x of batch < 5 ? [db, linear] : [db]) assert.deepEqual(sorted(x.relation('d').rows()), want, `graph ${i} after batch ${batch}`);
      done.batches++;
      done.rows += want.length;
      done['negative weights'] += added.filter(e => e[2] < 0).length;
      if (batch < 5) done.better += db.changes('d').removed.length; else done.removed += db.changes('d').removed.length;
    }
    done.graphs++;
  }
  return done;
}
/**
 * Values that improve for hundreds of rounds, in up to three relations that take turns, beside Bellman and Ford's
 * algorithm. Both executors look for an endless line after 64, 128, … rounds. So to see a wrong line, or to miss one,
 * they need graphs that still improve then. A last edge may close a circle that improves for ever.
 */
export function lines(seed: number, graphs: number) {
  const { int, list, pick, next } = random(seed), done = { graphs: 0, batches: 0, endless: 0, 'over 64 rounds': 0, 'over 128': 0, longest: 0 };
  const compiled = [1, 2, 3].flatMap(turns => (['min', 'max'] as const).map(best => ({ turns, sign: best === 'min' ? 1 : -1, g: withMid(datalog.compiler([
    `d0(X, ${best}(C)) :- s(X, C).`, ...list(turns, () => 0).map((_, k) => `d${(k + 1) % turns}(Y, ${best}(C + W)) :- d${k}(X, C), w(X, Y, W).`),
    'near(X) :- d0(X, C). far(X) :- node(X), not near(X).'].join('\n'), s => s.input('s', 2).input('w', 3).input('node', 1))) })));
  for (let i = 0; i < graphs; i++) {
    const { turns, sign, g } = pick(compiled), nodes = 40 + int(200), height = list(nodes, () => int(200));
    // A cheap line through all nodes, and dearer edges that arrive earlier. Heights make weights negative, but no circle.
    const names = list(nodes, () => next()).map((x, n) => [x, n]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const edge = (a: number, b: number, cost: number) => [names[a], names[b], cost + height[a] - height[b]] as const;
    const edges = [...list(nodes - 1, () => 0).map((_, a) => edge(a, a + 1, 0)),
      ...list(int(3 * nodes), () => { const a = int(nodes - 1), b = Math.min(nodes - 1, a + 1 + int(12)); return edge(a, b, 1 + int(40) + b - a); }),
      ...list(int(nodes), () => edge(int(nodes), int(nodes), 1 + int(20)))];
    const later = list(int(5), () => [edges.splice(int(edges.length), 1)[0]]);
    if (next() < .4) { const a = int(nodes - 1), b = a + 1 + int(nodes - 1 - a); later.push([edge(b, a, -1)], [edge(0, nodes - 1, 0)]); }
    const row = ([a, b, w]: readonly number[]) => [a, b, sign * w].map(BigInt), dbs = [datalog.open(g.get('program')), open(g.get('mid'))];
    let now: (typeof edges[number])[] = [], want: Map<string, string[]> | undefined;
    for (const [batch, added] of [edges, ...later].entries()) {
      const d = list(turns, () => Array<number>(nodes).fill(Infinity));
      d[0][names[0]] = 0;
      let round = 0;
      for (let better = true; better && round <= turns * nodes; round++) {
        better = false;
        for (const [a, b, w] of [...now, ...added]) for (let k = 0; k < turns; k++) {
          const to = d[(k + 1) % turns];
          if (d[k][a] + w < to[b]) { to[b] = d[k][a] + w; better = true; }
        }
      }
      const ends = round <= turns * nodes, about = () => `graph ${i}, ${nodes} nodes, ${turns} relations, batch ${batch}`;
      for (const db of dbs) {
        const change = () => db.apply((b: Batch) => {
          if (!batch) { b.insert('s', BigInt(names[0]), 0n); for (const n of names) b.insert('node', BigInt(n)); }
          for (const e of added) b.insert('w', ...row(e));
        });
        if (ends) change(); else assert.throws(change, /improves without end/, about());
      }
      if (ends) {
        now = [...now, ...added];
        const far = names.filter(n => d[0][n] === Infinity).map(n => [BigInt(n)]);
        want = new Map([['far', sorted(far)], ...d.map((to, k) => [`d${k}`, sorted(to.flatMap((w, n) => w === Infinity ? [] : [[n, sign * w].map(BigInt)]))] as const)]);
        const rounds = Math.max(...(dbs[0] as Database).report.components.map(c => c.rounds));
        if (rounds > 64) done['over 64 rounds']++;
        if (rounds > 128) done['over 128']++;
        done.longest = Math.max(done.longest, rounds);
      } else done.endless++;                                         // and both still have the last version
      for (const db of dbs) for (const [name, rows] of want!) assert.deepEqual(sorted(db.relation(name).rows()), rows, `${name}, ${about()}`);
      done.batches++;
    }
    done.graphs++;
  }
  return done;
}
