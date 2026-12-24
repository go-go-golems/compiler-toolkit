// More random Datalog programs than the tests of apps/datalog run: the database, Mid's interpreter, Wasm with and without
// the optimizer, and a question in front. From the repository root:
// node --conditions=ctk-source <this file> [count = 2000] [seed = 2026]
import { mid } from '@go-go-golems/ctk-mid';
import { answersOf, withQuestion } from '../../../../../../apps/datalog/src/demand.ts';
import { datalog } from '../../../../../../apps/datalog/src/index.ts';
import { evaluate, withMid } from '../../../../../../apps/datalog/src/mid.ts';
import { tupleKey } from '../../../../../../apps/datalog/src/relation.ts';
import { random } from '../../../../../../apps/datalog/test/random.ts';

const [count = 2000, seed = 2026] = process.argv.slice(2).map(Number), r = random(seed);
const sorted = (rows: Iterable<readonly any[]>) => [...rows].map(tupleKey).sort().join();
let rows = 0, relations = 0;
for (let i = 0; i < count; i++) {
  const { source, arity, constants } = r.program(), g = withMid(datalog.compiler(source), { rows: 1024 });
  g.set('strategy', r.pick(Object.values(datalog.strategies)));
  const db = datalog.open(g.get('program')), run = evaluate(g.get('mid'), { engine: i % 10 ? 'wasm' : 'mid', plan: i % 2 ? mid.standard : undefined });
  const names = Object.keys(arity).filter(name => new RegExp(`\\b${name}\\(`).test(source));
  for (const name of names) {
    const want = db.relation(name).rows();
    rows += want.length;
    relations++;
    if (sorted(run.rows(name)) !== sorted(want)) throw Error(`${name} differs on Mid\n${source}`);
  }
  const name = r.pick(names), question = { name, args: r.list(arity[name], () => r.next() < .6 ? r.pick(constants) : null) };
  const fits = (row: readonly unknown[]) => row.every((x, k) => question.args[k] === null || question.args[k] === x);
  const asked = datalog.open(withQuestion(datalog.compiler(source), question).get('program')).relation(answersOf(question)).rows();
  if (sorted(asked.filter(fits)) !== sorted(db.relation(name).rows().filter(fits))) throw Error(`the question ${JSON.stringify(question)} differs\n${source}`);
}
console.log(`${count} programs, seed ${seed}: ${relations} relations with ${rows} rows on Mid, and one question for each program. No difference.`);
