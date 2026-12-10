// generic-engines-3.test.ts — generic versions before mid's optimizer on mid's interpreter and WebAssembly against tjs,
// share 3 of 3 of the corpus (generic.ts)
import { engineTest } from './generic.ts';

engineTest(false, ['mid', 'wasm'], 3, 3);
