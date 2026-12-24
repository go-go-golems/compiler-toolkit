// not, min and max in both databases of apps/datalog, against a naive evaluator that shares no code with the app or the textbook.
// Programs are valid by construction (levels), so a refusal is a finding, too. Batches contain insertions, for the database also
// removals, symbols where a rule adds, integers that linear memory cannot add, and weights that make programs endless.
// node --conditions=ctk-source 06-naive-negation-best.mjs SOURCE_FOLDER SEED SECONDS [keyed: no best relation without a key]
import { pathToFileURL } from 'node:url';
const [folder, seedArg = '1', seconds = '40', keyed] = process.argv.slice(2);
const load = f => import(pathToFileURL(`${folder}/${f}`).href);
const { datalog } = await load('index.ts'), { open, withMid } = await load('mid.ts');
const key = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x + 'n' : x);
let s = Number(seedArg) * 2654435761 >>> 0;
const rnd = n => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; }, pick = xs => xs[rnd(xs.length)], times = (n, f) => Array.from({ length: n }, f);
const NODES = ['a', 'b', 'c', 'd'], LIMIT = 200;
const INPUTS = [{ name: 'n', cols: 'N' }, { name: 'c', cols: 'N' }, { name: 'e', cols: 'NNI' }, { name: 's', cols: 'NI' }, { name: 't', cols: 'NI' }].map(p => ({ ...p, level: 0 }));

function program(low) {
  const preds = [...INPUTS], rules = [];
  for (let level = 1; level <= 2 + rnd(3); level++) {
    const kind = pick(['min', 'max']);
    const here = times(1 + rnd(2), (_, i) => { const best = rnd(3) ? (rnd(6) ? kind : pick(['min', 'max'])) : undefined; return { name: `p${level}${'xy'[i]}`, level, best, cols: best ? pick(['NI', 'NI', 'NNI', keyed ? 'NI' : 'I']) : pick(['N', 'N', 'NN', 'NI']) }; });
    preds.push(...here);
    for (const head of here) for (let k = 1 + rnd(3); k--;) {
      const readable = preds.filter(p => p.level <= level), below = preds.filter(p => p.level < level), body = [], nodes = [], fixed = [], moving = [];
      for (let g = 1 + rnd(3); g--;) {
        const p = rnd(3) ? pick(readable) : rnd(2) ? INPUTS[2] : pick(here), changes = p.level === level && p.best;
        body.push({ p, args: [...p.cols].map(c => {
          if (c === 'N') { if (!rnd(8)) return { c: pick(NODES) }; const v = pick(['X', 'Y', 'Z']); nodes.push(v); return v; }
          if (!changes && !rnd(8)) return { c: BigInt(low + rnd(5)) };
          if (!changes && fixed.length && !rnd(6)) return pick(fixed);
          const v = 'V' + (fixed.length + moving.length + g * 10); if (!changes) fixed.push(v); else moving.push({ v, best: p.best }); return v;
        }) });
      }
      if (rnd(2)) for (let g = 1 + rnd(2); g--;) {
        const p = pick(below), args = [...p.cols].map(c => { const vs = c === 'N' ? nodes : fixed; return vs.length && rnd(6) ? pick(vs) : { c: c === 'N' ? pick(NODES) : BigInt(low + rnd(5)) }; });
        // Often the very row that another goal has read: a best value then gets worse when the negated relation grows.
        const read = body.find(o => !o.not && o.p.cols === p.cols && !(o.p.best && o.p.level === level));
        body.splice(rnd(body.length + 1), 0, { p, args: read && rnd(3) ? read.args : args, not: true });
      }
      const values = [...fixed, ...moving.filter(m => m.best === head.best).map(m => m.v)], usable = moving.filter(m => m.best === head.best).map(m => m.v);
      const args = [...head.cols].map((c, i) => c === 'N' ? (nodes.length && rnd(8) ? pick(nodes) : { c: pick(NODES) }) : head.best && i === head.cols.length - 1
        ? { sum: [...usable.length && rnd(4) ? [pick(usable)] : [], ...times(rnd(3), () => values.length && rnd(4) ? pick(values) : { c: BigInt(rnd(5) - 2) })] } : fixed.length && rnd(6) ? pick(fixed) : { c: BigInt(low + rnd(5)) });
      const last = args.at(-1); if (last.sum && !last.sum.length) last.sum.push(values.length ? pick(values) : { c: BigInt(rnd(4)) });
      rules.push({ head, args, body });
    }
  }
  return { preds, rules, levels: Math.max(...preds.map(p => p.level)) };
}
const show = x => typeof x === 'string' ? x : x.sum ? 0 : String(x.c), term = (x, head) => x.sum ? `${head.best}(${x.sum.map(show).join(' + ')})` : show(x);
const print = ({ rules }) => rules.map(({ head, args, body }) => `${head.name}(${args.map(x => term(x, head)).join(', ')}) :- ${body.map(g => `${g.not ? 'not ' : ''}${g.p.name}(${g.args.map(show).join(', ')})`).join(', ')}.`).join('\n');

/** All relations, or the reason why there is no result: 'symbol' or 'endless'. */
function naive({ preds, rules, levels }, facts) {
  const rel = new Map(preds.map(p => [p.name, new Map()])), place = (p, row) => key(p.best ? row.slice(0, -1) : row);
  for (const f of facts.values()) rel.get(f.name).set(key(f.row), f.row);
  for (let level = 1; level <= levels; level++) for (let round = 0, more = true; more; round++) {
    if (round > LIMIT) return 'endless';
    more = false; const found = [];
    for (const { head, args, body } of rules) if (head.level === level) {
      let envs = [{}];
      for (const g of [...body.filter(g => !g.not), ...body.filter(g => g.not)]) {
        const rows = [...rel.get(g.p.name).values()], fits = (env, row) => { const next = { ...env }; return g.args.every((x, i) => typeof x !== 'string' ? x.c === row[i] : x in next ? next[x] === row[i] : (next[x] = row[i], true)) ? next : undefined; };
        envs = g.not ? envs.filter(env => !rows.some(row => fits(env, row))) : envs.flatMap(env => rows.map(row => fits(env, row)).filter(Boolean));
      }
      for (const env of envs) {
        const value = x => typeof x === 'string' ? env[x] : x.c, terms = args.find(x => x.sum)?.sum.map(value);
        if (terms?.some(v => typeof v !== 'bigint')) return 'symbol';
        found.push([head, args.map(x => x.sum ? terms.reduce((a, b) => a + b) : value(x))]);
      }
    }
    for (const [head, row] of found) {
      const t = rel.get(head.name), k = place(head, row), old = t.get(k);
      if (!old || head.best && (head.best === 'min' ? row.at(-1) < old.at(-1) : row.at(-1) > old.at(-1))) { t.set(k, row); more = true; }
    }
  }
  return rel;
}
const keys = rows => [...rows].map(r => key(r)).sort().join('\n'), minus = (a, b) => { const out = new Set([...b.values()].map(key)); return keys([...a.values()].filter(r => !out.has(key(r)))); };
let current = ''; process.on('uncaughtExceptionMonitor', () => console.log('CRASH with\n' + current));
const count = { programs: 0, batches: 0, removals: 0, symbol: 0, endless: 0, 'too large': 0, 'changes with removed rows': 0, growths: 0, snapshots: 0, 'refused programs': 0 };
const stop = (what, ...rest) => { console.log(what + '\n' + rest.join('\n')); process.exit(1); };
for (const end = Date.now() + 1000 * Number(seconds); Date.now() < end;) {
  const low = rnd(3) ? 0 : -2, p = program(low), text = print(p); let graph;
  try { graph = withMid(datalog.compiler(text, schema => { for (const i of INPUTS) schema.input(i.name, i.cols.length); }), { rows: 2 ** (1 + rnd(5)) }); graph.get('program'); }
  catch (e) { if (count['refused programs']++ < 3) console.log('refused:', e.message, '\n' + text); continue; }
  let facts = new Map(); const none = new Map(p.preds.map(x => [x.name, new Map()])), first = naive(p, facts);
  current = text;
  if (typeof first === 'string') { try { datalog.open(graph.get('program')); stop('NO ERROR at open', first, text); } catch (e) { if (!/without end/.test(e.message)) throw e; } count.endless++; continue; }
  const removing = !rnd(3), dbs = [['database', datalog.open(graph.get('program'))], ...removing ? [] : [['linear', open(graph.get('mid'), { engine: rnd(4) ? 'wasm' : 'mid' })]]];
  let before = none, now = first; const kept = [], log = [];
  const compare = label => {
    for (const { name } of p.preds) for (const [kind, db] of dbs) {
      const want = [keys(now.get(name).values()), minus(now.get(name), before.get(name)), minus(before.get(name), now.get(name))], c = db.changes(name), got = [keys(db.relation(name).rows()), keys(c.added), keys(c.removed ?? [])];
      if (want[2]) count['changes with removed rows']++;
      want.forEach((w, i) => { if (w !== got[i]) stop(`DIFFERENCE ${label} ${kind} ${name} ${['rows', 'added', 'removed'][i]}`, text, log.join('\n'), 'want ' + w, 'got ' + got[i]); });
    }
  };
  compare('open');
  for (let b = 0; b < 6; b++) {
    const next = new Map(facts), edits = times(1 + rnd(b ? 4 : 9), () => {
      if (removing && facts.size && rnd(2)) { const f = pick([...facts.values()]); next.delete(key([f.name, f.row])); return { ...f, remove: true }; }
      const i = pick([...INPUTS, INPUTS[2], INPUTS[2]]), f = { name: i.name, row: [...i.cols].map(c => c === 'N' ? pick(NODES) : !rnd(60) ? pick(NODES) : !rnd(60) ? 2n ** 30n - BigInt(rnd(3)) : BigInt(low + rnd(6))) };
      next.set(key([f.name, f.row]), f); return f;
    });
    // an edit list is applied in order: replay it for the facts
    next.clear(); for (const [k, f] of facts) next.set(k, f); for (const f of edits) f.remove ? next.delete(key([f.name, f.row])) : next.set(key([f.name, f.row]), f);
    log.push(`batch ${b}: ${edits.map(f => `${f.remove ? '-' : '+'}${f.name}(${f.row.join(',')})`).join(' ')}`);
    const want = naive(p, next), errors = [];
    for (const [kind, db] of [...dbs].reverse()) {
      try { db.apply(x => { for (const f of edits) f.remove ? x.remove(f.name, ...f.row) : x.insert(f.name, ...f.row); }); errors.push(''); }
      catch (e) { errors.push(e.message); if (/too large/.test(e.message) && kind === 'linear') break; }
    }
    if (/too large/.test(errors[0])) { count['too large']++; before = before; if (keys(dbs[1][1].relation('e').rows()) !== keys(now.get('e').values())) stop('CHANGED by a failure', text, log.join('\n')); log.push('  (too large)'); compare('after too large'); continue; }
    const right = typeof want !== 'string' ? /^$/ : want === 'symbol' ? /needs integers|without end/ : /without end|needs integers/;
    errors.forEach((m, i) => { if (!right.test(m)) stop(`ERROR expected ${typeof want === 'string' ? want : 'none'}, got "${m}" from ${[...dbs].reverse()[i][0]}`, text, log.join('\n')); });
    if (typeof want === 'string') { count[want]++; log.push('  failed: ' + errors[0]); compare('after ' + want); continue; }
    facts = next; before = now; now = want; count.batches++; if (removing) count.removals++; else count.growths += dbs[1][1].report.restarts;
    compare('batch ' + b);
    if (!rnd(2)) for (const { name } of p.preds) for (const [kind, db] of dbs) kept.push([kind, name, b, db.relation(name), keys(now.get(name).values())]);
  }
  for (const [kind, name, b, snapshot, rows] of kept) { count.snapshots++; if (keys(snapshot.rows()) !== rows) stop(`SNAPSHOT of ${kind} ${name} after batch ${b}`, text, log.join('\n')); }
  count.programs++;
}
console.log(`seed ${seedArg}:`, JSON.stringify(count));
