// Compare every pair of neighbouring snapshots in JS captures, by identity and by text.
// node --conditions=ctk-source scripts/02-compare-captures.mjs FILE.json [--rows STEP] …
import { readFileSync } from 'node:fs';
import { decodeCapture } from '../../../../../../apps/workbench/src/js/decode.ts';
import { compare, track } from '../../../../../../packages/workbench/src/compare.ts';

const [file, flag, at] = process.argv.slice(2);
const c = decodeCapture(readFileSync(file, 'utf8'));
for (const fn of Object.keys(c.assembly.trace.functions)) {
  const steps = [...(c.summary.trace.functions[fn] ?? []), ...c.assembly.trace.functions[fn]];
  const snaps = steps.flatMap((s, step) => (s.ir ? [{ step, name: `${s.group}/${s.stage}`, snap: s.ir }] : []));
  console.log(`${fn}: ${file.split('/').pop()}, ${readFileSync(file).length} bytes`);
  console.log('step  stage                          lines | changed added removed moved renumbered | text +  -');
  for (let i = 1; i < snaps.length; i++) {
    const { step, name, snap } = snaps[i];
    const t = performance.now();
    const r = compare(snaps[i - 1].snap, snap);
    const ms = performance.now() - t;
    const x = compare(snaps[i - 1].snap, snap, false).counts;
    const n = r.counts;
    console.log(`${String(step).padStart(4)}  ${name.padEnd(30)} ${String(snap.lines.length).padStart(5)} | ${[n.changed, n.added, n.removed, n.moved, r.rows.filter(q => q.renumbered).length].map(v => String(v).padStart(6)).join('')} ${r.recorded ? '' : 'TEXT '}| ${x.added} ${x.removed} | ${ms.toFixed(1)} ms`);
    if (flag === '--rows' && +at === step) for (const q of r.rows) {
      const A = q.a === undefined ? undefined : snaps[i - 1].snap.lines[q.a];
      const why = snap.events?.[(A ?? snap.lines[q.b]).id];
      console.log(`  ${{ same: ' ', changed: '~', added: '+', removed: '-' }[q.kind]}${q.moved ? '^' : ' '} ${(A?.text ?? '').slice(0, 50).padEnd(50)} | ${(q.b === undefined ? '' : snap.lines[q.b].text).slice(0, 60).padEnd(60)} ${q.origin === undefined ? '' : `from line ${q.origin} `}${why ? JSON.stringify(why) : ''}`);
    }
  }
}
