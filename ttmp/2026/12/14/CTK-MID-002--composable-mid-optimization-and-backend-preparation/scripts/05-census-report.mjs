// Passive report over saved timing output. No automatic changes to the optimizer.
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? new URL('../sources/mid-census-v1.jsonl', import.meta.url);
const rows = readFileSync(file, 'utf8').trim().split('\n').map(s => JSON.parse(s));
const baseline = rows.filter(r => r.choice === 'standard');
const cell = row => [row.executed, row.noChange, Object.values(row.skipped).reduce((a, b) => a + b, 0)].join(' / ');
const table = headers => {
  console.log('| ' + headers.join(' | ') + ' |');
  console.log('|---|' + '---:|'.repeat(headers.length - 1));
};
table(['Slot', ...baseline.map(r => r.k + ' (' + r.client + ')')]);
for (const slot of Object.keys(baseline[0].visits))
  console.log('| `' + slot + '` | ' + baseline.map(r => cell(r.visits[slot])).join(' | ') + ' |');

console.log('');
table(['Kernel', 'Client', 'Omitted slot', 'Visits', 'No change', 'Optimizer ms', 'Text bytes', 'Checksum']);
for (const row of rows) {
  const visits = Object.values(row.visits);
  const sum = key => visits.reduce((n, v) => n + v[key], 0);
  console.log('| ' + [row.k, row.client, row.choice === 'standard' ? 'none' : row.choice,
    sum('executed'), sum('noChange'), row.optimizerMs.median.toFixed(3) + (row.optimizerMs.noisy ? '~' : ''),
    row.textBytes, row.checksum].join(' | ') + ' |');
}
