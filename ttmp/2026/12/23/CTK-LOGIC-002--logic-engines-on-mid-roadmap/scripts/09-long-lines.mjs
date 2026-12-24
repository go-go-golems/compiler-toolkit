// min, max and long lines of improvements in both databases of apps/datalog, against Bellman-Ford. Both look for an endless
// program after 64, 128, … rounds, so a wrong refusal or a missed circle needs graphs that are still improving then.
// Weights are c + h(u) - h(v) with c >= 0: many are negative, and no circle is. Some batches then add a circle that is.
// node --conditions=ctk-source 09-long-lines.mjs SOURCE_FOLDER SEED SECONDS
import { pathToFileURL } from 'node:url';
const [folder, seed = '1', seconds = '40'] = process.argv.slice(2), load = f => import(pathToFileURL(`${folder}/${f}`).href);
const { datalog } = await load('index.ts'), { open, withMid } = await load('mid.ts');
let s = Number(seed) * 2654435761 >>> 0 || 1;
const rnd = n => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; };
// K relations take turns: an edge of kind k leads from d(k) to d(k+1). `sign` -1 turns min into max.
const rules = (K, best) => `d0(X, ${best}(C)) :- source(X, C).\n` + Array.from({ length: K }, (_, k) => `d${(k + 1) % K}(Y, ${best}(C + W)) :- d${k}(X, C), edge(X, Y, W).`).join('\n') + '\nfar(X) :- node(X), not near(X).\nnear(X) :- d0(X, C).\n';
/** The best values for (k, node), or 'endless'. */
function bellman(n, K, edges, from) {
  const d = new Array(n * K).fill(Infinity); d[from] = 0;
  for (let i = 0; i <= n * K; i++) {
    let changed = false;
    for (const [u, v, w] of edges) for (let k = 0; k < K; k++) { const x = d[k * n + u] + w, at = (k + 1) % K * n + v; if (x < d[at]) { d[at] = x; changed = true; } }
    if (!changed) return d;
  }
  return 'endless';
}
const total = { programs: 0, batches: 0, endless: 0, 'over 64 rounds': 0, 'over 128': 0, 'longest run': 0, differences: 0 }, until = performance.now() + 1000 * seconds;
while (performance.now() < until) {
  const K = 1 + rnd(3), n = 40 + rnd(160), sign = rnd(2) ? 1 : -1, h = Array.from({ length: n }, () => rnd(200)), edges = new Map(), from = rnd(n);
  const weigh = (u, v, c) => c + h[u] - h[v], put = (u, v, w) => { const k = u + ',' + v; if (edges.has(k)) return false; edges.set(k, [u, v, w]); return true; };
  // a line through all nodes in a random order, cheap, and dearer short cuts, so that values keep improving for long
  const order = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = rnd(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  const at = order.indexOf(from); [order[0], order[at]] = [order[at], order[0]];
  for (let i = 0; i + 1 < n; i++) put(order[i], order[i + 1], weigh(order[i], order[i + 1], 0));
  for (let i = rnd(3 * n); i--;) { const a = rnd(n), b = Math.min(n - 1, a + 1 + rnd(12)); if (a !== b) put(order[a], order[b], weigh(order[a], order[b], 1 + rnd(40) + (b - a))); }
  for (let i = rnd(n); i--;) { const a = rnd(n), b = rnd(n); if (a !== b) put(order[a], order[b], weigh(order[a], order[b], 1 + rnd(20))); }
  const all = [...edges.values()], later = []; for (let i = rnd(6); i-- && all.length > 1;) later.push(all.splice(rnd(all.length), 1)[0]);
  const facts = list => list.map(([u, v, w]) => ['edge', 'n' + u, 'n' + v, BigInt(sign * w)]);
  const shuffled = all.map(e => [rnd(1 << 20), e]).sort((a, b) => a[0] - b[0]).map(e => e[1]);
  const source = rules(K, sign > 0 ? 'min' : 'max'), schema = q => q.input('source', 2).input('edge', 3).input('node', 1);
  const dbs = [datalog.open(datalog.compiler(source, schema).get('program')), open(withMid(datalog.compiler(source, schema)).get('mid'))];
  const start = [['source', 'n' + from, 0n], ...h.map((_, i) => ['node', 'n' + i]), ...facts(shuffled)];
  const batches = [start, ...later.map(e => facts([e]))]; let known = shuffled.slice();
  if (!rnd(3)) { const i = rnd(n - 1), j = i + 1 + rnd(n - 1 - i), k = `${order[j]},${order[i]}`; if (!edges.has(k)) { const e = [order[j], order[i], weigh(order[j], order[i], -1)]; later.push(e); batches.push(facts([e])); } }
  total.programs++;
  for (const [b, batch] of batches.entries()) {
    const next = b ? [...known, later[b - 1]] : known, want = bellman(n, K, next, from); total.batches++;
    const text = want === 'endless' ? want : JSON.stringify([...want.map((x, i) => x === Infinity ? 0 : `d${Math.floor(i / n)} n${i % n} ${sign * x || 0}`).filter(x => x), ...h.map((_, i) => want[i] === Infinity ? `far n${i}` : 0).filter(x => x)].sort());
    const got = dbs.map(db => {
      try { db.apply(q => { for (const f of batch) q.insert(...f); }); } catch (e) { return /improves without end/.test(e.message) ? 'endless' : 'error: ' + e.message; }
      return JSON.stringify([...Array.from({ length: K }, (_, k) => db.relation('d' + k).rows().map(([x, c]) => `d${k} ${x} ${c}`)).flat(), ...db.relation('far').rows().map(([x]) => `far ${x}`)].sort());
    });
    got.forEach((g, i) => { if (g !== text) { total.differences++; if (total.differences < 6) console.log(`DIFFERS in ${['the database', 'linear memory'][i]}: program ${total.programs}, batch ${b}, ${n} nodes, ${K} relations, ${next.length} edges\n  want ${text.slice(0, 160)}\n  got  ${g.slice(0, 300)}`); } });
    if (want === 'endless') { total.endless++; continue; }
    known = next;
    if (got[0] === text) { const r = Math.max(...dbs[0].report.components.map(c => c.rounds), 0); total['longest run'] = Math.max(total['longest run'], r); if (r > 64) total['over 64 rounds']++; if (r > 128) total['over 128']++; }
  }
}
console.log(`seed ${seed}: ${JSON.stringify(total)}`);
process.exitCode = total.differences ? 1 : 0;
