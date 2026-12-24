// Removals on graphs of 6 to 60 nodes over long runs of batches: paths by breadth-first search, distances by Dijkstra, nodes without
// a path by a set difference, and joins of two relations that lose rows in the same batch, also behind a negated goal. Shares no code with the app. Snapshots and changes() are compared after each batch.
// With `linear`, the database in linear memory: with little room, so that relations grow in the middle of a batch, and with the
// functions for repairs from the start or from the first removal on. Old snapshots are read again at the end.
// node --conditions=ctk-source 11-larger-graphs-with-removals.mjs SOURCE_FOLDER SEED SECONDS [linear]
import { pathToFileURL } from 'node:url';
const [folder, seedArg = '1', seconds = '40', linear] = process.argv.slice(2);
const { datalog } = await import(pathToFileURL(`${folder}/index.ts`).href), mid = linear && await import(pathToFileURL(`${folder}/mid.ts`).href);
let s = Number(seedArg) * 2654435761 >>> 0;
const rnd = n => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; };
const SOURCE = {
  linear: 'path(X,Y) :- edge(X,Y,W). path(X,Z) :- path(X,Y), edge(Y,Z,W).',
  double: 'path(X,Y) :- edge(X,Y,W). path(X,Z) :- path(X,Y), path(Y,Z).',
  mutual: 'odd(X,Y) :- edge(X,Y,W). even(X,Z) :- odd(X,Y), edge(Y,Z,W). odd(X,Z) :- even(X,Y), edge(Y,Z,W). path(X,Y) :- odd(X,Y). path(X,Y) :- even(X,Y).',
};
const REST = ` apart(X,Y) :- node(X), node(Y), not path(X,Y). dist(X, min(W)) :- source(S), edge(S,X,W). dist(Y, min(D + W)) :- dist(X,D), edge(X,Y,W), not closed(Y).
  far(max(D)) :- dist(X,D). alone(X) :- node(X), not reached(X). reached(X) :- dist(X,D).
  both(X,T) :- edge(X,Y,W), tag(Y,T). front(X,Y) :- node(X), not closed(X), edge(X,Y,W). near(X,D) :- node(X), dist(X,D), not closed(X).`;
const NAMES = ['path', 'apart', 'dist', 'far', 'alone', 'both', 'front', 'near'];
function expected({ n, edges, closed, tags }) {
  const next = Array.from({ length: n }, () => []), out = Object.fromEntries(NAMES.map(x => [x, new Set()]));
  for (const [x, y, w] of edges.values()) next[x].push([y, w]);
  for (let x = 0; x < n; x++) {
    const seen = new Set(), todo = [x];
    while (todo.length) for (const [y] of next[todo.pop()]) if (!seen.has(y)) { seen.add(y); todo.push(y); }
    for (let y = 0; y < n; y++) out[seen.has(y) ? 'path' : 'apart'].add(`${x},${y}`);
  }
  // the first step ignores `closed`, and later ones do not
  const dist = Array(n).fill(Infinity), done = new Set();
  for (const [y, w] of next[0]) dist[y] = Math.min(dist[y], w);
  for (;;) {
    let x = -1;
    for (let k = 0; k < n; k++) if (!done.has(k) && dist[k] < Infinity && (x < 0 || dist[k] < dist[x])) x = k;
    if (x < 0) break;
    done.add(x);
    for (const [y, w] of next[x]) if (!closed.has(y)) dist[y] = Math.min(dist[y], dist[x] + w);
  }
  dist.forEach((d, x) => d < Infinity ? out.dist.add(`${x},${d}`) : out.alone.add(`${x}`));
  if (done.size) out.far.add(`${Math.max(...[...done].map(x => dist[x]))}`);
  dist.forEach((d, x) => { if (d < Infinity && !closed.has(x)) out.near.add(`${x},${d}`); });
  for (const [x, y] of edges.values()) { if (!closed.has(x)) out.front.add(`${x},${y}`); for (const t of tags.get(y) ?? []) out.both.add(`${x},${t}`); }
  return out;
}
const text = rows => new Set([...rows].map(r => r.map(v => typeof v === 'object' ? v.text : String(v)).map(x => x.replace(/^n(?=\d)/, '')).join()));
const same = (a, b) => a.size === b.size && [...a].every(x => b.has(x));
const count = { databases: 0, batches: 0, repair: 0, 'gave up': 0, rebuild: 0, insert: 0, initial: 0, none: 0, grown: 0, snapshots: 0, wrong: 0 }, end = Date.now() + seconds * 1000;
while (Date.now() < end && count.wrong < 5) {
  const kind = Object.keys(SOURCE)[rnd(3)], n = rnd(2) ? 6 + rnd(12) : 30 + rnd(31), many = n * (1 + rnd(3)), edges = new Map(), closed = new Set(), tags = new Map();
  const node = k => datalog.string('n' + k), edge = ([x, y, w]) => [node(x), node(y), BigInt(w)];
  const compiler = datalog.compiler(SOURCE[kind] + REST, schema => { schema.input('edge', 3); schema.input('node', 1); schema.input('source', 1); schema.input('closed', 1); schema.input('tag', 2); });
  const options = { repair: [undefined, Infinity, 0.6, 0.2][rnd(4)] ?? 0.6 }, program = compiler.get('program'), old = [];
  const db = linear ? mid.open(mid.lower(program, { rows: 16 << rnd(9), repairs: rnd(2) === 1 }), options) : datalog.open(program, options);
  const add = (b, k) => { for (; k > 0; k--) { const e = [rnd(n), rnd(n), 1 + rnd(9)], key = e.join(); if (!edges.has(key)) { edges.set(key, e); b.insert('edge', ...edge(e)); } } };
  const drop = (b, k) => { for (; k > 0 && edges.size; k--) { const key = [...edges.keys()][rnd(edges.size)]; b.remove('edge', ...edge(edges.get(key))); edges.delete(key); } };
  const mark = (b, k, t, on) => { const at = tags.get(k) ?? tags.set(k, new Set()).get(k); if (at.has(t) !== on) { if (on) at.add(t); else at.delete(t); b[on ? 'insert' : 'remove']('tag', node(k), BigInt(t)); } };
  const turn = (b, k) => { if (closed.delete(k)) b.remove('closed', node(k)); else { closed.add(k); b.insert('closed', node(k)); } };
  db.apply(b => { for (let k = 0; k < n; k++) { b.insert('node', node(k)); mark(b, k, rnd(4), true); } b.insert('source', node(0)); add(b, many); });
  let before = expected({ n, edges, closed, tags });
  count.databases++;
  for (let batch = 0; batch < 60 && Date.now() < end; batch++) {
    db.apply(b => {
      const what = rnd(5);
      if (what !== 1) drop(b, 1 + (rnd(8) ? rnd(3) : rnd(edges.size + 1)));
      if (what) add(b, what === 1 ? 1 + rnd(4) : edges.size < many ? 1 + rnd(4) : rnd(2));
      if (!rnd(4)) turn(b, rnd(n));
      // an edge goes, and in the same batch the tag at its end, or its beginning is closed or opened
      if (rnd(2) && edges.size) { const key = [...edges.keys()][rnd(edges.size)], [x, y] = edges.get(key); b.remove('edge', ...edge(edges.get(key))); edges.delete(key); if (rnd(2)) mark(b, y, [...tags.get(y) ?? [], 0][0], false); else turn(b, x); }
      if (rnd(2)) mark(b, rnd(n), rnd(4), true);
    });
    count.batches++;
    if (linear) count.grown += db.report.restarts;
    for (const c of db.report.components ?? db.report.groups ?? []) if (c.mode === 'rebuild' && c.repair) count['gave up']++; else count[c.mode]++;
    const now = expected({ n, edges, closed, tags });
    for (const name of NAMES) {
      const change = db.changes(name), plus = new Set([...now[name]].filter(x => !before[name].has(x))), minus = new Set([...before[name]].filter(x => !now[name].has(x)));
      if (!same(text(db.relation(name).rows()), now[name]) || !same(text(change.added), plus) || !same(text(change.removed), minus)) { count.wrong++; console.log(`${kind}, ${n} nodes, batch ${batch}: ${name} is wrong`); }
    }
    before = now;
    if (linear && !rnd(6)) old.push([now, NAMES.map(name => db.relation(name))]);
  }
  for (const [then, snapshots] of old) NAMES.forEach((name, k) => { count.snapshots++; if (!same(text(snapshots[k].rows()), then[name])) { count.wrong++; console.log(`${kind}, ${n} nodes: an old snapshot of ${name} is wrong`); } });
}
console.log(`seed ${seedArg}: ${JSON.stringify(count)}`);
