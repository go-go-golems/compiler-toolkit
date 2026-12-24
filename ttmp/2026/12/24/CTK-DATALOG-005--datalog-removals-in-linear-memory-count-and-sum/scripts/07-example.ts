// The words behind the rows of a small relation in linear memory, before and after two removals. The generated functions
// are called here as the host calls them.   From the repository root: node --conditions=ctk-source <this file>
import { instantiate } from '@go-go-golems/ctk-run';
import { Constants } from '../../../../../../apps/datalog/src/constants.ts';
import { datalog } from '../../../../../../apps/datalog/src/index.ts';
import { MODES, STATE, withMid } from '../../../../../../apps/datalog/src/mid.ts';

const lowered = withMid(datalog.compiler('edge(x,x). path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).'), { rows: 32, repairs: true }).get('mid');
const vm = instantiate(lowered.program), { dv } = vm.mem0(), words = new Constants(lowered.constants), path = lowered.relations.find(r => r.name === 'path')!, at = lowered.groups![0].at;
const word = (base: number, k: number) => dv.getInt32(base + 4 * k, true), call = (name: string, ...xs: number[]) => vm.invoke(name, xs)[0] as number;
const text = (r: number) => Array.from({ length: 2 }, (_, k) => words.value(word(path.rows, 2 * r + k))).join('');
function batch(what: string, first: 0 | 1, ...edits: [edit: string, x: string, y: string][]) {
  call('begin', first);
  for (const [edit, x, y] of edits) call(edit + ' edge', words.word(x), words.word(y));
  call('update', 2 ** 31 - 1, -1);
  const n = call('size of path'), base = call('base of path'), row = (name: string, cell: (r: number) => string | number) => console.log('  ' + name.padEnd(7) + Array.from({ length: n }, (_, r) => String(cell(r)).padStart(5)).join(''));
  const fate = (r: number) => word(path.fates!, r), dead = (r: number) => r < base || fate(r) - 1 >>> 0 < n;
  console.log(`${what}: ${call('valid of path')} rows, ${MODES[word(at, STATE.indexOf('mode'))]}, ${STATE.filter(s => ['lost', 'doubts', 'out', 'back'].includes(s)).map(s => `${s} ${word(at, STATE.indexOf(s))}`).join(', ')}`);
  row('number', r => r);
  row('row', r => word(path.rows, 2 * r) || word(path.rows, 2 * r + 1) ? text(r) : '-');
  row('fate', r => fate(r) >>> 0 >= 0xc0000000 ? 'mark' : fate(r));
  row('link', r => word(path.links!, r));
  row('', r => dead(r) ? 'dead' : '');
}
// The newest row of an index comes first. In this order, `path` gets the numbers of the report.
batch('at first', 1, ['insert', 'a', 'c'], ['insert', 'c', 'b'], ['insert', 'b', 'c'], ['insert', 'a', 'b']);
batch('- edge(a,b)', 0, ['remove', 'a', 'b']);
batch('- edge(a,c)', 0, ['remove', 'a', 'c']);
