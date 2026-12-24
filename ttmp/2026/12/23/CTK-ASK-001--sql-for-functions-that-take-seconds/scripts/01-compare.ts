// 01-compare.ts — the same questions to SQLite, to Squirreling and to this engine: how many calls, and how long.
//
//   npm install --prefix /tmp/squirreling squirreling@0.17.17
//   cd apps/ask && node --conditions=ctk-source ../../ttmp/2026/12/23/CTK-ASK-001--sql-for-functions-that-take-seconds/scripts/01-compare.ts /tmp/squirreling/node_modules/squirreling/src/index.js
//
// All three see the 150 reviews of examples/shop.ts. A call takes as long for each of them: 424 to 956 ms for `angry`,
// depending on the text. The pauses are divided by SPEED here, and the times multiplied by it. SQLite's functions
// cannot wait, so its time is the sum of its calls.
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { FUNCTIONS, products, read, reviews, shop, taking } from '../../../../../../apps/ask/examples/shop.ts';

const SPEED = 10;
type Name = keyof typeof FUNCTIONS;
const names = Object.keys(FUNCTIONS) as Name[];

// @ts-ignore a plain script
const { EXAMPLES } = await import('../sources/page/examples.js') as { EXAMPLES: { title: string; sql: string }[] };
const { collect, executeSql } = await import(pathToFileURL(process.argv[2]).href);
const text = (rows: Record<string, unknown>[]) => rows.map(r => JSON.stringify(Object.values(r).map(v => (typeof v === 'boolean' ? Number(v) : typeof v === 'bigint' ? Number(v) : v)))).sort().join();

function bySqlite(sql: string) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE reviews(id INTEGER, product INTEGER, stars INTEGER, posted TEXT, body TEXT); CREATE TABLE products(id INTEGER, name TEXT, category TEXT, price INTEGER)');
  for (const r of reviews) db.prepare('INSERT INTO reviews VALUES (?, ?, ?, ?, ?)').run(r.id, r.product, r.stars, r.posted, r.body);
  for (const p of products) db.prepare('INSERT INTO products VALUES (?, ?, ?, ?)').run(p.id, p.name, p.category, p.price);
  let calls = 0, ms = 0;
  for (const f of names) db.function(f, { deterministic: true }, (body: unknown) => { calls++; ms += taking(f, String(body)); const v = read(f, String(body)); return typeof v === 'string' ? v : BigInt(v as number); });
  const rows = db.prepare(sql).all() as Record<string, unknown>[];
  return { calls, ms, rows: text(rows) };
}
async function bySquirreling(sql: string) {
  let calls = 0, out = 0, most = 0;
  const functions = Object.fromEntries(names.map(f => [f.toUpperCase(), {
    arguments: { min: 1, max: 1 },
    apply: async (body: string) => { calls++; most = Math.max(most, ++out); await new Promise(r => setTimeout(r, taking(f, body) / SPEED)); out--; return read(f, body); },
  }]));
  const start = performance.now(), rows = await collect(executeSql({ tables: { reviews, products }, query: sql, functions }));
  return { calls, ms: (performance.now() - start) * SPEED, most, rows: text(rows) };
}
async function byThis(sql: string, atOnce: number, lookAhead: number | 'likely' = 0) {
  let out = 0, most = 0;
  const query = shop({ speed: SPEED, atOnce }).query(sql), start = performance.now();
  const run = query.start({ lookAhead, observe: e => { if (e.kind === 'call') most = Math.max(most, ++out); else if (e.kind === 'answer' || e.kind === 'dropped') out--; } });
  await run.idle();
  return { calls: run.counts.calls, ms: (performance.now() - start) * SPEED, most, rows: text(run.rows()), dropped: run.counts.dropped, bytes: run.save().memory.length, work: run.counts.work };
}

const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`.padStart(8), n = (x: number) => String(x).padStart(4);
for (const { title, sql } of EXAMPLES) {
  const a = bySqlite(sql), b = await bySquirreling(sql), c = await byThis(sql, 8), d = await byThis(sql, 256, 0), e = await byThis(sql, 8, 'likely'), f = await byThis(sql, 8, 8);
  const same = new Set([a.rows, b.rows, c.rows, d.rows, e.rows, f.rows]).size === 1;
  console.log(`${title}\n  ${sql.replace(/\s+/g, ' ')}`);
  console.log(`  SQLite              ${n(a.calls)} calls ${s(a.ms)}   one at a time`);
  console.log(`  Squirreling         ${n(b.calls)} calls ${s(b.ms)}   ${b.most} at once at most`);
  console.log(`  this, 8 at once     ${n(c.calls)} calls ${s(c.ms)}   ${c.most} at once at most, saved ${c.bytes} bytes, ${c.work.toFixed(1)} ms of work`);
  console.log(`  this, 256 at once   ${n(d.calls)} calls ${s(d.ms)}   ${d.most} at once at most`);
  console.log(`  this, 8, likely     ${n(e.calls)} calls ${s(e.ms)}   ${e.most} at once at most, ${e.calls - c.calls} more than needed`);
  console.log(`  this, 8, 8 ahead    ${n(f.calls)} calls ${s(f.ms)}   ${f.most} at once at most, ${f.calls - c.calls} more than needed`);
  console.log(`  ${same ? 'the same rows' : `DIFFERENT ROWS\n${a.rows}\n${b.rows}\n${c.rows}\n${e.rows}`}\n`);
}
