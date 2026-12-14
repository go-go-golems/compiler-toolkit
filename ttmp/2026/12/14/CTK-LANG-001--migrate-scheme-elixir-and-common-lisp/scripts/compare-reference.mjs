// Summarize the three logs of a local Gate run. No compiler or reference
// program runs here. See log/02 for the command that produced these logs.
import { readFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const [beam, source, registry] = process.argv.slice(2).map(read);
const baseline = read('ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv');
const records = text => new Map(text.trim().split('\n').slice(1).map(line => {
  const columns = line.split('\t');
  return [columns[0], { status: columns[5], blocker: columns[6] }];
}));
const before = records(baseline);
const after = records(registry.split('LEDGER-BEGIN\n')[1].split('\nLEDGER-END')[0]);
const { revision, statuses } = JSON.parse(registry.split('SUMMARY ')[1].split('\n')[0]);
const differences = [];
for (const name of new Set([...before.keys(), ...after.keys()])) {
  const a = before.get(name), b = after.get(name);
  if (a?.status !== b?.status || a?.blocker !== b?.blocker)
    differences.push({ name, before: a, after: b });
}
console.log(JSON.stringify({
  elixir: beam.split('\n').filter(line => line.includes('agree')),
  commonLisp: {
    source: source.split('\n').filter(line => line.startsWith('PASS ')),
    revision, statuses, before: before.size, after: after.size, differences,
  },
}, null, 2));
