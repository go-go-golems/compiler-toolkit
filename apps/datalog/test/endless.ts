// Is "improves without end" said exactly when it is true? Random groups of two best relations and a plain one that need
// each other, with weights of any sign, beside a naive evaluation that shares nothing with the app but its rules.
import assert from 'node:assert/strict';
import { datalog } from '../src/index.ts';
import type { Database, Program, Row } from '../src/index.ts';
import { instantiate } from '@go-go-golems/ctk-run';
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
    const keys = predicates.reduce((n, p) => n + constants ** (p.best ? p.arity - 1 : p.arity), 0), text = () => predicates.map(p => sorted(all.get(p.id)!.values()).join('|')).join('\n');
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
            put(then, head.predicate.id, head.args.map(x => typeof x === 'number' ? result[x] : x), head.predicate.best);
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
