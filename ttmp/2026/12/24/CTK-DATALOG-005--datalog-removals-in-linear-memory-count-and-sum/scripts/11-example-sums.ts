// The words behind the rows of a relation with sums, before `finish` and after each batch. The generated functions are
// called here as the host calls them.   From the repository root: node --conditions=ctk-source <this file>
import { instantiate } from '@go-go-golems/ctk-run';
import { Constants } from '../../../../../../apps/datalog/src/constants.ts';
import { datalog } from '../../../../../../apps/datalog/src/index.ts';
import { withMid } from '../../../../../../apps/datalog/src/mid.ts';

const lowered = withMid(datalog.compiler('total(X, sum(W)) :- road(X, Y, W).', s => s.input('road', 3)), { rows: 32, repairs: true }).get('mid');
const vm = instantiate(lowered.program), { dv } = vm.mem0(), words = new Constants(lowered.constants), total = lowered.relations.find(r => r.name === 'total')!;
const word = (base: number, k: number) => dv.getInt32(base + 4 * k, true), call = (name: string, ...xs: number[]) => vm.invoke(name, xs)[0] as number;
type Edit = [edit: 'insert' | 'remove', x: string, y: string, w: bigint];
function batch(what: string, first: 0 | 1, ...edits: Edit[]) {
  call('begin', first);
  for (const [edit, x, y, w] of edits) call(edit + ' road', words.word(x), words.word(y), words.word(w));
  call('update', 2 ** 31 - 1, -1);
  const n = call('size of total'), base = call('base of total'), row = (name: string, cell: (r: number) => unknown) => console.log('  ' + name.padEnd(8) + Array.from({ length: n }, (_, r) => String(cell(r)).padStart(6)).join(''));
  const fate = (r: number) => word(total.fates!, r);
  console.log(what);
  row('number', r => r);
  row('row', r => word(total.rows, 2 * r + 1) ? `${words.value(word(total.rows, 2 * r))} ${words.value(word(total.rows, 2 * r + 1))}` : word(total.rows, 2 * r) ? `${words.value(word(total.rows, 2 * r))} -` : '-');
  row('fate', fate);
  row('link', r => word(total.links!, r));
  row('matches', r => dv.getBigInt64(total.numbers! + 8 * r, true));
  row('', r => r < base || fate(r) - 1 >>> 0 < n ? 'dead' : '');
}
batch('at first', 1, ['insert', 'a', 'b', 5n], ['insert', 'a', 'c', 5n], ['insert', 'a', 'c', 7n], ['insert', 'b', 'c', 1n]);
batch('- road(a,c,7), + road(a,d,2)', 0, ['remove', 'a', 'c', 7n], ['insert', 'a', 'd', 2n]);
batch('- road(b,c,1)', 0, ['remove', 'b', 'c', 1n]);
batch('- road(a,b,5), + road(a,b,2), + road(a,e,3): the same sum', 0, ['remove', 'a', 'b', 5n], ['insert', 'a', 'b', 2n], ['insert', 'a', 'e', 3n]);
