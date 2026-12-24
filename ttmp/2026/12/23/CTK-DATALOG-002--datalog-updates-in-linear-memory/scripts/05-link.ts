// D2: when does a row enter the indexes? In `insert`, as today; in a function that runs before a variant reads the index;
// or when the mark `hi` moves past the row?
// From the repository root: node --conditions=ctk-source <this file> [nodes] [part of a workload's name] [runs]
import { datalog } from '@go-go-golems/ctk-datalog';
import { lower, start } from './prototype.ts';
import { answer, graph, median, now, rules, strategies } from './workloads.ts';
import type { Workload } from './workloads.ts';

const best = (xs: number[]) => Math.min(...xs);
const nodes = Number(process.argv[2] ?? 400), only = process.argv[3] ?? '', runs = Number(process.argv[4] ?? 9), inserts = 15;
for (const w of (Object.keys(rules) as Workload[]).filter(w => w.includes(only))) {
  const n = w === 'path, two recursive goals' ? nodes / 2 : nodes, { facts, later } = graph(n, (['triangles', 'two edges'].includes(w) ? 20 : 2) * n, inserts);
  for (const s of ['most known columns (today)', 'delta first in both'] as const) {
    const program = datalog.compiler(facts(w) + rules[w]).set('strategy', strategies[s]).get('program');
    const versions = { today: lower(program, { updates: false, link: 'insert', guard: false }), 'in insert': lower(program, { link: 'insert' }), 'before reading': lower(program, { link: 'before' }), 'when hi moves': lower(program, { link: 'advance' }) };
    const first: Record<string, number[]> = { today: [], 'in insert': [], 'before reading': [], 'when hi moves': [] }, one: Record<string, number[]> = { 'in insert': [], 'before reading': [], 'when hi moves': [] }, rest: typeof one = { 'in insert': [], 'before reading': [], 'when hi moves': [] };
    const contents = new Set<string>();
    for (let k = 0; k < runs; k++) {
      const order = Object.keys(versions);
      for (const name of [...order.slice(k % 4), ...order.slice(0, k % 4)]) {                    // each version takes each place equally often
        const lowered = versions[name as keyof typeof versions];
        const { call, memory } = start(lowered);
        let t = now();                                                        // loading the facts included
        for (const { name, row } of lowered.facts) call('insert ' + name, ...row);
        call(name === 'today' ? 'evaluate' : 'update'); first[name].push(now() - t);
        if (name === 'today') continue;
        later.forEach((e, i) => {
          const row = e.map(lowered.number);
          t = now(); call('begin'); call('insert edge', ...row); call('update');
          (i ? rest : one)[name].push(now() - t);
        });
        if (!k) contents.add(lowered.rows(memory(), answer(w), call('size of ' + answer(w))).join(' '));       // the same rows in the same order
      }
    }
    if (contents.size > 1) throw Error('different rows');
    const show = (r: Record<string, number[]>, digits: number, of = median) => Object.entries(r).map(([k, v]) => `${k} ${of(v).toFixed(digits)}`).join(', ');
    console.log(`${w}, ${n} nodes, ${s}, ${runs} runs, alternately\n   first evaluation (best): ${show(first, 1, best)} ms, (median): ${show(first, 1)} ms
    first inserted edge (best): ${show(one, 3, best)} ms, the next ${inserts - 1}, each (median): ${show(rest, 3)} ms`);
  }
}
