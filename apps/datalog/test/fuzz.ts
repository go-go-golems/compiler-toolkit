// More random programs than `npm test` has time for: npm run -s fuzz -w apps/datalog -- [seed] [programs]
import { compare, maintain, questions } from './updates.ts';

const [seed = 21, programs = 250] = process.argv.slice(2).map(Number);
console.log('updated databases beside new ones:', maintain(seed, programs));
console.log('linear memory beside both:', compare(seed, programs));
console.log('questions:', questions(seed, programs));
