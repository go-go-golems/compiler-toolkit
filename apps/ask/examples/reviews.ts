// reviews.ts — a query that stops in one process and goes on in another:
//
//   npm run -s example -w apps/ask
//
// The first process runs it until twelve answers are there, and writes what it knows to a file. A second process, with
// no answers of its own, reads the file and finishes.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Run } from '../src/index.ts';
import { reviews, shop } from './shop.ts';

const SQL = `SELECT id, posted, summary(body) AS summary
FROM reviews
WHERE angry(body)
ORDER BY posted DESC
LIMIT 5`;
const print = (run: Run) => { for (const r of run.rows()) console.log(`  ${r.id}  ${r.posted}  ${r.summary}`); };
const counts = ({ calls, answers, dropped }: Run['counts']) => `${calls} calls, ${answers} answers${dropped ? `, ${dropped} given up` : ''}`;

const [file] = process.argv.slice(2), db = shop({ speed: 20 });
if (!file) {
  const query = db.query(SQL);
  console.log(`${SQL}\n\n${query.explain()}\n\n${reviews.length} reviews. Process 1:`);
  const run = query.start({ observe: e => { if (e.kind === 'answer' && run.counts.answers === 12) run.pause({ now: true }); } });
  await run.idle();
  print(run);
  const { sql, stamp, memory } = run.save(), folder = mkdtempSync(join(tmpdir(), 'ask-')), saved = join(folder, 'query.json');
  writeFileSync(saved, JSON.stringify({ sql, stamp, memory: Buffer.from(memory).toString('base64') }));
  console.log(`  … ${counts(run.counts)}. Saved: ${memory.length} bytes.\n\nProcess 2:`);
  const { status } = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), saved], { stdio: 'inherit' });
  rmSync(folder, { recursive: true });
  process.exitCode = status ?? 1;
} else {
  const { sql, stamp, memory } = JSON.parse(readFileSync(file, 'utf8'));
  const run = db.resume({ sql, stamp, memory: new Uint8Array(Buffer.from(memory, 'base64')) });
  if (await run.idle() !== 'finished') throw run.error;
  print(run);
  console.log(`  ${counts(run.counts)}.`);
}
