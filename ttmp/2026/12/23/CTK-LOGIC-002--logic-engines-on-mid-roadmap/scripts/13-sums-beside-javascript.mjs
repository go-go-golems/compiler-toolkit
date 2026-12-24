// Sums and counts over long runs of batches, beside sums that plain loops compute: over a join, over two rules, over paths, over the
// best values of another relation, with a negated goal, and without a key. Shares no code with the app.
// node --conditions=ctk-source 13-sums-beside-javascript.mjs SOURCE_FOLDER SEED SECONDS
import { pathToFileURL } from 'node:url';
const [folder, seedArg = '1', seconds = '40'] = process.argv.slice(2);
const { datalog } = await import(pathToFileURL(`${folder}/index.ts`).href), mid = await import(pathToFileURL(`${folder}/mid.ts`).href);
let s = Number(seedArg) * 2654435761 >>> 0;
const rnd = n => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; };
const SOURCE = `path(X,Y) :- edge(X,Y,W). path(X,Z) :- path(X,Y), edge(Y,Z,W).
  weight(X, sum(W)) :- edge(X,Y,W), not closed(Y).
  tagged(X, count(T)) :- edge(X,Y,W), tag(Y,T).
  both(X, sum(W + V)) :- edge(X,Y,W), edge(Y,Z,V). both(X, sum(-3)) :- tag(X,T).
  reach(X, count(Y)) :- path(X,Y).
  near(X, min(W)) :- edge(X,Y,W).
  all(sum(W)) :- near(X,W).
  big(X) :- weight(X,W), reach(X,W).
  most(max(W)) :- weight(X,W).
  open(X, sum(W)) :- tag(X,T), not closed(X), edge(X,Y,W).`;
const NAMES = ['weight', 'tagged', 'both', 'reach', 'near', 'all', 'big', 'most', 'open'];
function expected({ n, edges, tags, closed }) {
  const out = Object.fromEntries(NAMES.map(x => [x, new Map()])), es = [...edges.values()], ts = [...tags.values()], add = (name, key, v) => out[name].set(key, (out[name].get(key) ?? 0) + v);
  for (const [x, y, w] of es) {
    if (!closed.has(y)) add('weight', x, w);
    if (!closed.has(x)) for (const [t] of ts) if (t === x) add('open', x, w);
    for (const [t] of ts) if (t === y) add('tagged', x, 1);
    for (const [y2, , v] of es) if (y2 === y) add('both', x, w + v);
    out.near.set(x, Math.min(out.near.get(x) ?? Infinity, w));
  }
  for (const [x] of ts) add('both', x, -3);
  for (let x = 0; x < n; x++) {
    const seen = new Set(), todo = [x];
    while (todo.length) { const at = todo.pop(); for (const [a, b] of es) if (a === at && !seen.has(b)) { seen.add(b); todo.push(b); } }
    if (seen.size) out.reach.set(x, seen.size);
  }
  if (out.near.size) out.all.set('', [...out.near.values()].reduce((a, b) => a + b));
  if (out.weight.size) out.most.set('', Math.max(...out.weight.values()));
  const rows = Object.fromEntries(NAMES.map(name => [name, new Set([...out[name]].map(([k, v]) => k === '' ? `${v}` : `${k},${v}`))]));
  rows.big = new Set([...out.weight].filter(([x, w]) => out.reach.get(x) === w).map(([x]) => `${x}`));
  return rows;
}
const text = rows => new Set([...rows].map(r => r.map(v => typeof v === 'object' ? v.text.slice(1) : String(v)).join()));
const same = (a, b) => a.size === b.size && [...a].every(x => b.has(x));
const count = { databases: 0, batches: 0, compared: 0, failed: 0, wrong: 0, modes: {} }, end = Date.now() + seconds * 1000;
const compiler = datalog.compiler(SOURCE, schema => { schema.input('edge', 3); schema.input('tag', 2); schema.input('closed', 1); }), program = compiler.get('program');
while (Date.now() < end && count.wrong < 5) {
  const n = 4 + rnd(12), many = n * (1 + rnd(3)), state = { n, edges: new Map(), tags: new Map(), closed: new Set() }, share = [undefined, Infinity, 0.2, 0][rnd(4)], options = share === undefined ? {} : { repair: share };
  const node = k => datalog.string('n' + k), rows = 16 << rnd(7);
  const dbs = { database: datalog.open(program, options), plain: mid.open(mid.lower(program, { rows }), options), repairs: mid.open(mid.lower(program, { rows, repairs: true }), options) };
  count.databases++;
  let before = expected(state), grow = true;
  for (let batch = 0; batch < 80 && Date.now() < end; batch++) {
    if (rnd(10) === 0) grow = !grow;
    const edits = [], put = (name, map, key, row) => { map.set(key, row); edits.push(['insert', name, row]); }, take = (name, map) => { const keys = [...map.keys()]; if (!keys.length) return; const key = keys[rnd(keys.length)]; edits.push(['remove', name, map.get(key)]); map.delete(key); };
    for (let k = 1 + rnd(4); k > 0; k--) {
      const what = rnd(8), up = state.edges.size < many && (grow || rnd(3) === 0);
      if (what < 5) if (up) { const e = [rnd(n), rnd(n), rnd(9) - 3]; put('edge', state.edges, e.join(), e); } else take('edge', state.edges);
      else if (what < 7) if (rnd(2)) { const e = [rnd(n), rnd(4)]; put('tag', state.tags, e.join(), e); } else take('tag', state.tags);
      else { const k = rnd(n); if (state.closed.delete(k)) edits.push(['remove', 'closed', [k]]); else { state.closed.add(k); edits.push(['insert', 'closed', [k]]); } }
    }
    // batch 40: a match that cannot be added up, so that everything has to be as before
    const bad = batch === 40, now = expected(state), onlyNew = edits.every(e => e[0] === 'insert');
    for (const [kind, db] of Object.entries(dbs)) {
      const words = ([, name, row]) => [name, ...row.map((v, k) => name === 'edge' && k === 2 ? BigInt(v) : node(v))];
      if (bad) {
        let message = '';
        try { db.apply(b => { for (const e of edits) b[e[0]](...words(e)); b.insert('edge', node(0), node(1), datalog.string('none')); }); } catch (error) { message = error.message; }
        if (!/needs integers/.test(message)) { count.wrong++; console.log(`${kind}: no refusal, but ${message}`); }
        for (const name of NAMES) if (!same(text(db.relation(name).rows()), before[name])) { count.wrong++; console.log(`${kind}: ${name} has changed in a batch that failed`); }
        count.failed++;
      }
      db.apply(b => { for (const e of edits) b[e[0]](...words(e)); });
      for (const c of db.report.components ?? db.report.groups ?? []) { const mode = `${kind} ${c.mode}`; count.modes[mode] = (count.modes[mode] ?? 0) + 1; }
      for (const name of NAMES) {
        const change = db.changes(name), plus = new Set([...now[name]].filter(x => !before[name].has(x))), minus = new Set([...before[name]].filter(x => !now[name].has(x)));
        count.compared++;
        if (!same(text(db.relation(name).rows()), now[name]) || !same(text(change.added), plus) || !same(text(change.removed), minus)) { count.wrong++; console.log(`${kind}, ${n} nodes, batch ${batch}${onlyNew ? ' (only new facts)' : ''}: ${name} is ${[...text(db.relation(name).rows())]}, and should be ${[...now[name]]}`); }
      }
    }
    count.batches++;
    before = now;
  }
}
console.log(`seed ${seedArg}: ${JSON.stringify(count)}`);
