// D2: what the ability to update costs a program that is evaluated once.
// From the repository root: node --conditions=ctk-source <this file> [nodes] [part of a workload's name]
//   today        what apps/datalog/src/mid.ts generates: rows enter the indexes in `insert`, no insert variants, no guards
//   without      the prototype without insert variants and their indexes
//   with         the prototype with them
//   from empty   the prototype without seed variants: `update` computes everything, beginning with empty relations
import { datalog } from '@go-go-golems/ctk-datalog';
import { lower, start } from './prototype.ts';
import { answer, graph, median, now, rules, strategies } from './workloads.ts';
import type { Workload } from './workloads.ts';

const nodes = Number(process.argv[2] ?? 400), only = process.argv[3] ?? '', runs = 12;
const best = (xs: number[]) => Math.min(...xs);
for (const w of (Object.keys(rules) as Workload[]).filter(w => w.includes(only))) {
  const n = w === 'path, two recursive goals' ? nodes / 2 : nodes, text = graph(n, (['triangles', 'two edges'].includes(w) ? 20 : 2) * n, 0).facts(w) + rules[w];
  for (const s of ['most known columns (today)', 'delta first in both'] as const) {
    const program = datalog.compiler(text).set('strategy', strategies[s]).get('program');
    const old = lower(program, { updates: false, link: 'insert', guard: false }), lean = lower(program, { updates: false }), full = lower(program, { seeds: true }), design = lower(program);
    const ms: Record<string, number[]> = { today: [], without: [], with: [], 'from empty': [] }, sizes = new Set<number>();
    const parts: Record<string, number[]> = { lower: [], optimize: [], encode: [], instantiate: [] };
    const code = [0, 0, 0, 0];
    for (let k = 0; k < runs; k++) {
      const versions = [['today', old, 'evaluate'], ['without', lean, 'evaluate'], ['with', full, 'evaluate'], ['from empty', design, 'update']] as const;
      for (const [name, lowered, entry] of [...versions.slice(k % 4), ...versions.slice(0, k % 4)]) {        // each takes each place equally often
        const { call, ms: at, code: bytes } = start(lowered);
        const t = now();                                                      // loading the facts included: the first write to a page costs, wherever it happens
        for (const { name, row } of lowered.facts) call('insert ' + name, ...row);
        call(entry); ms[name].push(now() - t);
        sizes.add(call('size of ' + answer(w)));
        code[['today', 'without', 'with', 'from empty'].indexOf(name)] = bytes;
        if (name === 'from empty') for (const [p, x] of Object.entries(at)) parts[p].push(x);
      }
      const t = now(); lower(program); parts.lower.push(now() - t);
    }
    if (sizes.size > 1) throw Error('different sizes');
    console.log(`${w}, ${n} nodes, ${s}\n   best of ${runs}: ${Object.entries(ms).map(([k, v]) => `${k} ${best(v).toFixed(1)}`).join(', ')} ms\n   medians: ${Object.entries(ms).map(([k, v]) => `${k} ${median(v).toFixed(1)}`).join(', ')} ms\n   code ${code.join(', ')} bytes, memory ${lean.bytes >> 20}, ${full.bytes >> 20}, ${design.bytes >> 20} MB | ${Object.entries(parts).map(([k, v]) => `${k} ${median(v).toFixed(1)}`).join(', ')} ms`);
  }
}
