// One graph in which a value is improved in place just before the first look for an endless line, for the vault report.
// node --conditions=ctk-source [--import ./21-one-origin.hook.mjs] 21-one-origin.ts [LENGTH]
import { datalog } from '@go-go-golems/ctk-datalog';
import { open, withMid } from '@go-go-golems/ctk-datalog/mid';
import { instantiate } from '@go-go-golems/ctk-run';
import { Constants } from '../../../../../../apps/datalog/src/constants.ts';

const rules = 'dist(X, min(C)) :- source(X, C). dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).';
type Edge = readonly [string, string, bigint];
const [from = 56, to = 72] = process.argv.slice(2).map(Number);
for (let length = from; length < to; length++) {
  // a line a -> l1 -> … -> lN of weight 0, then lN -> k (10), lN -> o (1), in this order, k -> n (1), o -> n (1), n -> k (1)
  const line = ['a', ...Array.from({ length }, (_, i) => 'l' + (i + 1))], end = line[length];
  const edges: Edge[] = [...line.slice(1).map((y, i): Edge => [line[i], y, 0n]), [end, 'k', 10n], [end, 'o', 1n], ['k', 'n', 1n], ['o', 'n', 1n], ['n', 'k', 1n]];
  const g = withMid(datalog.compiler(rules, s => s.input('source', 2).input('edge', 3)), { rows: 256 }), lowered = g.get('mid');
  const said = [() => datalog.open(g.get('program')), () => open(lowered)].map(make => {
    const db = make();
    try { db.apply((b: any) => { b.insert('source', 'a', 0n); for (const e of edges) b.insert('edge', ...e); }); } catch (e) { return (e as Error).message; }
    return db.relation('dist').rows().filter(r => /^[kno]$/.test(String(r[0]))).map(r => r.join(' ')).join(', ');
  });
  if (from + 1 < to) { if (said[0] !== said[1]) console.log(`length ${length}: database: ${said[0]}; linear memory: ${said[1]}`); continue; }
  console.log(`length ${length}\n  database:      ${said[0]}\n  linear memory: ${said[1]}`);
  const vm = instantiate(lowered.program), words = new Constants(lowered.constants), memory = vm.mem0().dv, dist = lowered.relations.find(r => r.name === 'dist')!;
  const word = (at: number) => memory.getInt32(at, true), row = (r: number) => [0, 1].map(k => words.value(word(dist.rows + 8 * r + 4 * k))).join(' ');
  vm.invoke('begin', [1]);
  vm.invoke('insert source', ['a', 0n].map(v => words.word(v)));
  for (const e of edges) vm.invoke('insert edge', e.map(v => words.word(v)));
  console.log(`  update(64) returns ${vm.invoke('update', [64])[0]}, and dist has ${vm.invoke('size of dist', [])[0]} rows:`);
  for (let r = Math.max(0, length - 1); r < (vm.invoke('size of dist', [])[0] as number); r++) {
    const origin = word(dist.origins! + 4 * r), heir = word(dist.heirs! + 4 * r);
    console.log(`    row ${r}: ${row(r).padEnd(6)} origin ${origin ? `row ${(origin - dist.rows) / 8}: ${row((origin - dist.rows) / 8)}` : '-'}${heir ? `, heir row ${heir - 1}` : ''}`);
  }
}
