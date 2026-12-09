// generic-optimized-2.test.ts — generic versions after mid's optimizer on mid's interpreter, WebAssembly and native
// code against tjs, share 2 of 4 of the corpus (generic.ts)
import { NO_NATIVE } from '../src/index.ts';
import { engineTest } from './generic.ts';

engineTest(true, ['mid', 'wasm', ...(NO_NATIVE ? [] : ['native' as const])], 2, 4);
