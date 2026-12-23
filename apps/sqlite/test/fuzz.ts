// node --conditions=ctk-source --stack-size=4000 test/fuzz.ts rules|values|sql [how many] [seed]
import { openDatabase } from '../src/build.ts';
import { checkQuery, checkRules, checkValues, Random, randomData } from './random.ts';
import type { Counts } from './random.ts';

const [what = 'rules', many = '1000', seed = '1'] = process.argv.slice(2);
const db = openDatabase({ log: console.log });
const r = new Random(Number(seed));
const counts: Counts = {};
const setup: string[] = [];
const check = { rules: checkRules, values: checkValues, sql: checkQuery }[what]!;
for (let i = 0; i < Number(many); i++) {
  if (what === 'sql' && i % 25 === 0) db.exec((setup[0] = randomData(r)));
  try {
    check(db, r, counts);
  } catch (e) {
    console.error('number ' + i + ' of seed ' + seed + ', ' + (e as Error).message + '\n' + setup.join('\n'));
    console.error((e as Error).cause);
    process.exit(1);
  }
}
db.close();
console.table(Object.fromEntries(Object.entries(counts).sort()));
