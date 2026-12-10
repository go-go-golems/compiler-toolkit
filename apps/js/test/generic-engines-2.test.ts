// generic-engines-2.test.ts — generic versions before mid's optimizer on mid's interpreter and WebAssembly against tjs,
// share 2 of 3 of the corpus (generic.ts)
import { engineTest } from './generic.ts';

engineTest(false, ['mid', 'wasm'], 2, 3);
