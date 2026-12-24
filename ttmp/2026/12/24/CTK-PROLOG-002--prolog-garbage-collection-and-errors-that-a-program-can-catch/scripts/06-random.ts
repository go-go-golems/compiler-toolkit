// Random programs against the textbook's machines: all answers in order, and the error.
//   node --conditions=ctk-source --stack-size=4000 scripts/06-random.ts MODE SEED COUNT [wasm|native|mid]
// MODE: normal; stress (a collection at every call, with everything that is given up overwritten); watch (the same on WebAssembly,
// and each collection is compared with the host's collector); few (watch, but a collection only for every 8 cells or more)
import { compare, compareGoals } from '../../../../../../apps/prolog/test/random.ts';
const [mode = 'stress', seed = '1', count = '100', engine = 'wasm'] = process.argv.slice(2);
const options = ({ normal: {}, stress: { collect: 'stress' }, watch: { collect: 'stress', watch: true }, few: { first: 8, watch: true } } as const)[mode]!, t = performance.now();
const [plain, goals] = [compare, compareGoals].map(f => f(engine as 'wasm', +seed, +count, options)), all = (k: 'collections' | 'cells' | 'kept') => plain.seen[k] + goals.seen[k];
console.log(`| ${engine} | ${mode} | ${seed} | ${plain.compared} of ${count} | ${JSON.stringify(plain.skipped)} | ${goals.compared} of ${count} | ${JSON.stringify(goals.skipped)} | ${plain.answers + goals.answers} | ${goals.errors} | ${options && 'watch' in options ? `${all('collections')}: ${all('kept')} of ${all('cells')} cells kept` : ''} | ${((performance.now() - t) / 1000).toFixed(0)} |`);
