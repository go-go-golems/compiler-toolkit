// More random programs than the tests run: npm run -s fuzz -w apps/prolog -- wasm 7 2000
import { compare } from '../test/random.ts';

const [engine = 'wasm', seed = 1, count = 1000] = process.argv.slice(2);
console.log(`${engine}, seed ${seed}: ${compare(engine, +seed, +count)} of ${count} programs compared, no difference`);
