// worker.mjs — a stand-in for a test runner: one item at a time, a line per finished item in GATED_RESULTS.
// An item whose name starts with `bad` fails. Arguments: the milliseconds each item takes (default 10).
import { appendFileSync, readFileSync } from 'node:fs';

const per = Number(process.argv[2] ?? 10);
const items = readFileSync(process.env.GATED_ITEMS, 'utf8').split('\n').filter(Boolean);
for (const item of items) {
  await new Promise(r => setTimeout(r, per));
  appendFileSync(process.env.GATED_RESULTS, `${JSON.stringify({ item, outcome: item.startsWith('bad') ? 'fail' : 'pass' })}\n`);
}
