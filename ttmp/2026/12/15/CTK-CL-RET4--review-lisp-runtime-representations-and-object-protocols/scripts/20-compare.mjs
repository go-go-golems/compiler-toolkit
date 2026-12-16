// Summarize completed uu observations. This script runs no compiler or timer.
import { readFileSync } from 'node:fs';

const read = label => readFileSync(new URL('../sources/20-ret4-slots-' + label + '.jsonl', import.meta.url), 'utf8')
  .trim().split('\n').map(line => JSON.parse(line));
// The third label can point at a repeat or an integrated checkout.
const runs = ['before', 'fields', process.argv[2] ?? 'after'].map(read);
const [baseline] = runs;
if (runs.some(rows => rows.length !== baseline.length)) throw Error('Unequal number of measurements');
const groups = new Map();
for (let i = 0; i < baseline.length; i++) {
  const reference = baseline[i];
  for (const rows of runs) for (const key of ['node', 'signature', 'family', 'width', 'phase', 'round', 'count', 'checksum'])
    if (reference[key] !== rows[i][key]) throw Error('Unmatched ' + key + ' on line ' + (i + 1));
  const { family, width, phase, round, count } = reference;
  const key = [family, width, phase, round ? 'warm' : 'once', count].join(',');
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(runs.map(rows => rows[i].elapsed));
}
// The driver keeps single observations and groups of five warm rounds distinct.
const median = xs => [...xs].sort((a, b) => a - b)[(xs.length - 1) / 2];
const compare = (label, pairs) => [label + '_min', label + '_median', label + '_max',
  ...Array.from({ length: pairs }, (_, i) => label + '_' + (i + 1))];
const pairs = Math.max(...[...groups.values()].map(xs => xs.length));
console.log(['family', 'width', 'phase', 'sample', 'count', 'before_ms', 'fields_ms', 'after_ms',
  ...compare('fields_before', pairs), ...compare('after_before', pairs), ...compare('after_fields', pairs)].join(','));
for (const [key, rows] of groups) {
  const ratio = (a, b) => {
    const rs = rows.map(row => row[a] / row[b]);
    return [Math.min(...rs), median(rs), Math.max(...rs), ...rs, ...Array(pairs - rs.length)];
  };
  const ms = [0, 1, 2].map(i => median(rows.map(row => row[i])));
  console.log([key, ...ms, ...ratio(1, 0), ...ratio(2, 0), ...ratio(2, 1)].join(','));
}
