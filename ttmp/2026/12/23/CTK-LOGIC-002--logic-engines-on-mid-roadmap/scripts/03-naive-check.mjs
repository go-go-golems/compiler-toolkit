// Both databases of apps/datalog against a naive evaluator that shares no code with the app: random positive programs,
// batches of insertions, small relations that must grow, and batches whose callback throws.
// node --conditions=ctk-source 03-naive-check.mjs WORKTREE SEED SECONDS
import { pathToFileURL } from 'node:url';
const [root, seedArg = '1', seconds = '40'] = process.argv.slice(2);
const load = f => import(pathToFileURL(`${root}/apps/datalog/src/${f}`).href);
const { datalog } = await load('index.ts'), { open, withMid } = await load('mid.ts');
const key = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x + 'n' : x);
let s = Number(seedArg) * 2654435761 >>> 0;
const rnd = n => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; }, pick = xs => xs[rnd(xs.length)];
const CONST = ['a', 'b', 'c', 1n, 2n, datalog.string('d e'), datalog.string('a')], same = (x, y) => key(x) === key(y), show = v => typeof v === 'object' ? JSON.stringify(v.text) : String(v), VARS = ['X', 'Y', 'Z', 'W'];

function program() {
  const preds = [['e', 2, true], ['f', 1, true], ['g', 3, true], ['p', 2], ['q', 1 + rnd(2)], ['r', 1 + rnd(3)]];
  const rules = [];
  for (const [name, arity, input] of preds) if (!input) for (let n = 1 + rnd(3); n--;) {
    const body = Array.from({ length: 1 + rnd(3) }, () => { const [b, k] = pick(preds); return { name: b, args: Array.from({ length: k }, () => rnd(7) ? pick(VARS) : { c: pick(CONST) }) }; });
    const vars = body.flatMap(a => a.args).filter(x => typeof x === 'string');
    rules.push({ head: { name, args: Array.from({ length: arity }, () => vars.length && rnd(8) ? pick(vars) : { c: pick(CONST) }) }, body });
  }
  return { preds, rules };
}
const atom = a => `${a.name}(${a.args.map(x => typeof x === 'string' ? x : show(x.c)).join(', ')})`;
function naive({ preds, rules }, facts) {
  const rel = new Map(preds.map(([n]) => [n, new Map()]));
  for (const [n, row] of facts) rel.get(n).set(key(row), row);
  for (let more = true; more;) {
    more = false;
    for (const { head, body } of rules) {
      let envs = [{}];
      for (const a of body) envs = envs.flatMap(env => [...rel.get(a.name).values()].flatMap(row => {
        const next = { ...env };
        return a.args.every((x, i) => typeof x !== 'string' ? same(x.c, row[i]) : x in next ? same(next[x], row[i]) : (next[x] = row[i], true)) ? [next] : [];
      }));
      for (const env of envs) {
        const row = head.args.map(x => typeof x === 'string' ? env[x] : x.c), k = key(row), t = rel.get(head.name);
        if (!t.has(k)) { t.set(k, row); more = true; }
      }
    }
  }
  return rel;
}
const keys = rows => [...rows].map(r => key(r)).sort().join('\n');
const count = { programs: 0, batches: 0, rows: 0, restarts: 0, thrown: 0, skipped: 0 };
for (const end = Date.now() + 1000 * Number(seconds); Date.now() < end;) {
  const p = program(), arity = Object.fromEntries(p.preds.map(([n, k]) => [n, k])), inputs = p.preds.filter(x => x[2]).map(x => x[0]);
  const text = p.rules.map(r => `${atom(r.head)} :- ${r.body.map(atom).join(', ')}.`).join('\n');
  const fact = () => { const n = pick(inputs); return [n, Array.from({ length: arity[n] }, () => pick(CONST))]; };
  let graph;
  try { graph = withMid(datalog.compiler(text, schema => { for (const n of inputs) schema.input(n, arity[n]); }), { rows: 2 ** (1 + rnd(4)) }); graph.get('program'); }
  catch (e) { if (!count.skipped++) console.log('skipped:', e.message, '\n' + text); continue; }
  const facts = Array.from({ length: rnd(8) }, fact);
  const host = datalog.open(graph.get('program')), linear = open(graph.get('mid'), { engine: rnd(4) ? 'wasm' : 'mid' });
  let version = naive(p, []);
  const compare = (label, before, now) => {
    for (const [n] of p.preds) for (const [kind, db] of [['host', host], ['linear', linear]]) {
      const want = keys(now.get(n).values()), got = keys(db.relation(n).rows());
      const added = keys([...now.get(n)].filter(([k]) => !before.get(n).has(k)).map(x => x[1])), gotAdded = keys(db.changes(n).added);
      if (want !== got || added !== gotAdded) { console.log(`DIFFERENCE ${label} ${kind} ${n}\n${text}\nfacts ${key(facts)}\nwant ${want}\ngot ${got}\nadded ${added}\ngot added ${gotAdded}`); process.exit(1); }
    }
  };
  compare('first', new Map(p.preds.map(([n]) => [n, new Map()])), version);
  const all = [];
  for (let b = 0; b < 4; b++) {
    const batch = b ? Array.from({ length: 1 + rnd(5) }, fact) : facts, snapshot = linear.relation('p'), old = keys(version.get('p').values());
    if (!rnd(4)) { for (const db of [host, linear]) try { db.apply(x => { x.insert(...['e', 'a', 'zz']); throw Error('stop'); }); console.log('no error'); process.exit(1); } catch (e) { if (e.message !== 'stop') throw e; } count.thrown++; }
    for (const db of [host, linear]) db.apply(x => { for (const [n, row] of batch) x.insert(n, ...row); });
    all.push(...batch);
    const next = naive(p, all);
    compare('batch ' + b, version, next);
    if (keys(snapshot.rows()) !== old) { console.log('SNAPSHOT CHANGED\n' + text); process.exit(1); }
    version = next; count.batches++; count.restarts += linear.report.restarts; count.rows += linear.report.rows;
  }
  count.programs++;
}
console.log(`seed ${seedArg}:`, JSON.stringify(count));
