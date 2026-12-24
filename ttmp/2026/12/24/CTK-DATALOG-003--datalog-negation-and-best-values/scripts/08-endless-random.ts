// Is "improves without end" said exactly when it is true? Random groups of two best relations and a plain one that need
// each other, with weights of any sign. The reference is naive evaluation. Round n has the best of all derivations that
// are at most n deep. Without an improving circle, a best derivation needs no key twice on a path on which the value is
// passed on, and none twice on a path below a goal whose value is ignored. So twice as many rounds as keys are enough.
// From the repository root: node --conditions=ctk-source <this file> [seed] [programs]
import assert from 'node:assert/strict';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';
import { datalog } from './prototype/index.ts';
import type { Database, Program, Row } from './prototype/index.ts';
import { open, withMid } from './prototype/mid.ts';
import type { LinearDatabase } from './prototype/mid.ts';
import { tupleKey } from './prototype/relation.ts';

const [seed = 1, programs = 3000] = process.argv.slice(2).map(Number), next = numbers(seed);
const int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]): T => xs[int(xs.length)], list = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f);

function source() {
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
    if (next() < .7) body.push(`w(X,Y,I)`);
    const known = ['X', 'Y'].filter(v => body.some(g => g.includes(v))), sum = [...values.filter(() => next() < .7), ...body.some(g => g.startsWith('w')) && next() < .7 ? ['I'] : [], ...next() < .3 ? [String(int(5) - 2)] : []];
    lines.push(`${head}(${pick(known)}${head === 'on' ? '' : `,${kind}(${sum.length ? sum.join(' + ') : '1'})`}) :- ${body.sort(() => next() - .5).join(', ')}.`);
  }
  return { text: lines.join('\n'), constants };
}
/** All rows, or undefined if there is no end. */
function naive({ bound, plans }: Program, constants: number) {
  let all = new Map<number, Map<string, Row>>(bound.predicates.map(p => [p.id, new Map()]));
  const put = (to: typeof all, id: number, row: Row, best?: string) => {
    const key = tupleKey(best ? row.slice(0, -1) : row), old = to.get(id)!.get(key);
    if (!old || best && (best === 'min' ? row.at(-1)! < old.at(-1)! : row.at(-1)! > old.at(-1)!)) to.get(id)!.set(key, row);
  };
  for (const { predicate, row } of bound.facts) put(all, predicate.id, row);
  for (const { component: { predicates, rules } } of plans) {
    const rows = predicates.reduce((n, p) => n + constants ** (p.best ? p.arity - 1 : p.arity), 0), text = () => JSON.stringify(predicates.map(p => [...all.get(p.id)!.values()].map(tupleKey).sort()));
    for (let round = 0, before = ''; before !== (before = text()); round++) {
      if (round > 2 * rows + 2) return;
      const then = new Map(all);
      for (const { id } of predicates) then.set(id, new Map());
      for (const { head, body, sum } of rules) {
        const slots: any[] = [], read = (x: any) => typeof x === 'number' ? slots[x] : x;
        const visit = (k: number) => {
          if (k === body.length) {
            if (sum) slots[sum.slot] = sum.of.reduce((n: bigint, x) => n + read(x), 0n);
            put(then, head.predicate.id, head.args.map(read), head.predicate.best);
          } else for (const row of all.get(body[k].predicate.id)!.values()) {
            const kept = slots.slice();
            if (body[k].args.every((x, i) => { if (typeof x === 'number' && slots[x] === undefined) slots[x] = row[i]; return read(x) === row[i]; })) visit(k + 1);
            slots.length = 0; slots.push(...kept);
          }
        };
        visit(0);
      }
      all = then;
    }
  }
  return all;
}
const done = { programs: 0, endless: 0, 'and too large first': 0, ended: 0, rows: 0, 'most rounds': 0 };
for (let i = 0; i < programs; i++) {
  const { text, constants } = source(), g = withMid(datalog.compiler(text), { rows: 4096 }), program = g.get('program'), want = naive(program, constants.length);
  const attempt = (make: () => Database | LinearDatabase) => { try { return make(); } catch (e) { return (e as Error).message; } };
  const db = attempt(() => datalog.open(program));
  // The interpreter for all: a module for each of so many small programs would take longer.
  const linear = attempt(() => open(g.get('mid'), { engine: 'mid' }));
  done.programs++;
  if (!want) {
    done.endless++;
    assert.match(String(db), /without end/, text);
    if (/too large/.test(String(linear))) done['and too large first']++; else assert.match(String(linear), /without end/, text);
    continue;
  }
  done.ended++;
  if (typeof db === 'string') throw Error(db + '\n' + text);
  if (typeof linear === 'string') throw Error(linear + '\n' + text);
  done['most rounds'] = Math.max(done['most rounds'], ...db.report.components.map(c => c.rounds));
  for (const p of program.bound.predicates) {
    const rows = [...want.get(p.id)!.values()].map(tupleKey).sort();
    done.rows += rows.length;
    for (const d of [db, linear]) assert.deepEqual(d.relation(p.name).rows().map(tupleKey).sort(), rows, p.name + '\n' + text);
  }
}
console.log(`seed ${seed}:`, done);

// Many rounds, but an end: a ring of 200 nodes and some chords. A height for each node makes about half of the weights
// negative, and leaves every circle as long as it was. Then an edge closes a circle that is shorter than nothing.
const long = { graphs: 0, rounds: [] as number[], 'negative weights': 0, refused: 0 };
for (let i = 0; i < programs / 100; i++) {
  const nodes = 200, height = list(nodes, () => int(1000)), kind = pick(['min', 'max'] as const), sign = kind === 'min' ? 1 : -1, edges: [number, number, number][] = [];
  const edge = (a: number, b: number, w: number) => edges.push([a, b, sign * (w + height[b] - height[a])]);
  for (let k = 0; k < nodes; k++) edge(k, (k + 1) % nodes, int(3));
  for (let k = 0; k < 40; k++) edge(int(nodes), int(nodes), 200 + int(200));
  long['negative weights'] += edges.filter(e => sign * e[2] < 0).length;
  const text = edges.map(([a, b, w]) => `w(n${a},n${b},${w}).`).join(' ') + ` s(n0,0). m(X,${kind}(C)) :- s(X,C). m(Y,${kind}(C + W)) :- n(X,C), w(X,Y,W). n(X,${kind}(C)) :- m(X,C). on(X) :- m(X,C). n(Y,${kind}(C + W)) :- on(X), m(X,C), w(X,Y,W).`;
  const best = Array(nodes).fill(Infinity); best[0] = 0;
  for (let k = 0; k < nodes; k++) for (const [a, b, w] of edges) best[b] = Math.min(best[b], best[a] + sign * w);
  const g = withMid(datalog.compiler(text), { rows: 2 ** 14 }), db = datalog.open(g.get('program')), linear = open(g.get('mid'), { engine: i % 2 ? 'mid' : 'wasm' });
  long.graphs++; long.rounds.push(db.report.components[0].rounds);
  const want = best.map((d, k) => tupleKey(['n' + k, BigInt(sign * d)])).sort(), k = int(nodes - 1) + 1;
  for (const d of [db, linear]) {
    assert.deepEqual(d.relation('m').rows().map(tupleKey).sort(), want);
    assert.throws(() => d.apply(b => b.insert('w', 'n' + k, 'n0', BigInt(-sign * (best[k] + 1)))), /without end/);
    assert.deepEqual(d.relation('m').rows().map(tupleKey).sort(), want);
    long.refused++;
  }
}
console.log('long:', long);
