// Read saved Gate output. No compilation or timed job takes place here.
import { readFileSync } from 'node:fs';
import { median, summarize } from '../../../../../../tools/bench/stats.ts';

const read = file => readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
const full = read(new URL('../sources/mid-boundary-v1.jsonl', import.meta.url));
const costs = read(process.argv[2] ?? new URL('../sources/mid-boundary-v2.jsonl', import.meta.url));
function sample(rows, key, factor = 1) {
  const rounds = [...new Set(rows.map(x => x.round))];
  const s = summarize(rounds.map(i => median(rows.filter(r => r.round === i).map(r => r[key] * factor))));
  return s.median.toFixed(2) + (s.noisy ? '~' : '');
}

const kernels = full.filter(r => r.tools).map(r => r.k);
const edits = ['initial', 'late', 'early'];
console.log('| Kernel | Edit | Batch ms | Fresh ms | Replay ms | Replay copy ms | Passes fresh / replay | Retained values |');
console.log('|---|---|---:|---:|---:|---:|---:|---:|');
for (const k of kernels) for (const edit of edits) {
  const selected = costs.filter(x => x.k === k && x.edit === edit);
  const batch = selected.filter(x => x.mode === 'batch');
  const fresh = selected.filter(x => x.mode === 'fresh');
  const replay = selected.filter(x => x.mode === 'replay');
  console.log('| ' + [k, edit, sample(batch, 'totalMs'), sample(fresh, 'totalMs'), sample(replay, 'totalMs'),
    sample(replay, 'copyMs'), fresh[0].executed + ' / ' + replay[0].executed, replay[0].retainedValues].join(' | ') + ' |');
}
console.log('\n| Kernel | Edit | Build ms | Assembly bytes | Native ms | Checksum |');
console.log('|---|---|---:|---:|---:|---:|');
for (const k of kernels) for (const edit of edits) {
  const native = full.filter(x => x.k === k && x.edit === edit && x.nativeNs);
  console.log('| ' + [k, edit, native[0].nativeBuildMs.toFixed(2), native[0].asmBytes,
    sample(native, 'nativeNs', 1e-6), native[0].checksum].join(' | ') + ' |');
}
