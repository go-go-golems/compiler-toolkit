// What is in memory when the goal of the example runs. The goal writes, and the run pauses for that, so memory can be read.
//   node --conditions=ctk-source --stack-size=4000 05-report-values.ts
import { engines, prolog } from '../../../../../../apps/prolog/src/index.ts';
import { FUN, INT, WAIT } from '../../../../../../apps/prolog/src/cells.ts';
import { GOT } from '../../../../../../apps/prolog/src/machine.ts';

const c = prolog.open('step(N, X) :- X is N + 1, !, note(N, X).\nstep(N, N).\nnote(_, _).').compile('freeze(X, ( write(X), X =\\= 5 )), step(4, X)'), e = engines.mid(c.program, c.at.end);
const { symbols, at } = c, dv = () => e.memory(), word = (a: number) => dv().getInt32(a, true), rel = (a: number) => a - at.heap;
const show = (x: number, a: number) => {
  switch (x & 3) {
    case 0: return x === a ? 'free' : x === 0 ? '0' : `ref ${rel(x)}`;
    case 1: return `str ${rel(x - 1)}`;
    case 2: return `list ${rel(x - 2)}`;
  }
  const kind = x & 15;
  if (kind === WAIT) return `var ${rel(x >>> 2 & -4)}`;
  if (kind === INT) return String(x >> 4);
  if (kind === FUN) return `${symbols.names[x >>> 12].name}/${x >>> 4 & 255}`;
  return symbols.names[x >>> 4].name;
};
let code = e.start(), n = 0;
while (code === 3) {
  console.log(`\nThe goal writes for the ${++n === 1 ? 'first' : 'second'} time: ${show(word(at.args + 4), 0)}`);
  console.log('heap'); for (let a = at.heap; a < at.heap + 68; a += 4) console.log(`  ${String(rel(a)).padStart(4)}  ${show(word(a), a)}`);
  console.log('trail'); for (let a = at.trail; word(a) && a < at.trail + 32; a += 4) console.log(`  ${rel(word(a) & -4)} | ${word(a) & 3}${(word(a) & 3) === GOT ? '   the variable got a value' : ''}`);
  code = e.resume();
}
console.log('\nresult', code, 'X =', show(word(at.heap), at.heap));
console.log('functions', c.names.functions.filter(f => /@|^step/.test(f)).join(', '));
