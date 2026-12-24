// Random programs on the prototype against the textbook's machines: all answers in order, and the error. In the copy that
// 00-prototype.sh makes:
//   node --conditions=ctk-source --stack-size=4000 p7/06-random.ts MODE SEED COUNT [wasm|native|mid]
// MODE: normal; stress (a collection at every call, with everything that is given up overwritten); watch (the same on WebAssembly,
// and each collection is compared with the host's collector); few (watch, but a collection only for every 40 cells or more)
import { compare, compareGoals, totals } from '../apps/prolog/test/random.ts';
const [mode = 'stress', seed = '1', count = '100', engine = 'wasm'] = process.argv.slice(2);
const options = ({ normal: {}, stress: { collect: 'stress' }, watch: { collect: 'stress', watch: true }, few: { first: 40, watch: true } } as const)[mode]!, t = performance.now();
const why: Record<string, number> = {}, plain = compare(engine, +seed, +count, options, why), goals = compareGoals(engine, +seed, +count, options);
console.log(`${mode}, ${engine}, seed ${seed}: ${plain} of ${count} programs with clauses and ${goals.compared} of ${count} with goals as terms agree (${goals.answers} answers, ${goals.errors} errors). Skipped: ${JSON.stringify(why)} and ${JSON.stringify(goals.skipped)}; ${totals.collections} collections compared, ${totals.kept} of ${totals.cells} cells kept; ${((performance.now() - t) / 1000).toFixed(0)} s`);
