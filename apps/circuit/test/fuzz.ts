// fuzz.ts — random circuits for as long as you like:
//   node --conditions=ctk-source test/fuzz.ts [how many] [from]
//     [mixed | stages] [small]
// `small` compares them over frequency, around their resting point
import { check, checkSmall } from './random.ts';

const count = +(process.argv[2] ?? 2000);
const from = +(process.argv[3] ?? 1);
const make = process.argv[4] === 'stages' ? 'stages' : 'mixed';
const small = process.argv[5] === 'small';
const tally = { same: 0, differs: 0, unsettled: 0, refused: 0 };
let worst = 0;
let tries = 0;

for (let seed = from; seed < from + count; seed++) {
  const v = (small ? checkSmall : check)(seed, make);
  tally[v.what]++;
  if (v.what === 'same') {
    worst = Math.max(worst, v.off);
    tries += v.tries;
  }
  if (v.what === 'differs')
    console.log(`seed ${seed}: off by ${v.off.toExponential(1)}`);
}

const how = small
  ? 'for a small signal'
  : `${(tries / tally.same).toFixed(1)} tries per step`;
console.log(
  `${count} ${make} circuits from ${from}: ${tally.same} the same (within `
    + `${worst.toExponential(1)} of the peak, ${how}), `
    + `${tally.differs} differ, ${tally.unsettled} the reference `
    + `cannot settle, ${tally.refused} refused`
);
process.exitCode = tally.differs ? 1 : 0;
