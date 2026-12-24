// More random programs than `npm test` has time for: npm run -s fuzz -w apps/datalog -- [seed] [programs]
import { endless, lines, shortest } from './endless.ts';
import { compare, maintain, questions } from './updates.ts';

const [seed = 21, programs = 100] = process.argv.slice(2).map(Number);
for (const features of [{}, { not: true }, { best: true }, { not: true, best: true }, { sums: true }, { not: true, best: true, sums: true }]) {
  console.log('\nplain programs' + Object.keys(features).map(f => ` with ${f}`).join(''));
  console.log('updated databases beside new ones:', maintain(seed, programs, features));
  console.log('linear memory beside both:', compare(seed, programs, features));
  console.log('questions:', questions(seed, programs, features));
}
console.log('\nweights of any sign beside a naive evaluation:', endless(seed, programs));
console.log('distances beside three loops:', shortest(seed, programs));
console.log('hundreds of rounds, beside Bellman and Ford:', lines(seed, programs));
