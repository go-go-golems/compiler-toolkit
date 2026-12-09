// generic-programs-native.test.ts — the numbers-only corpus programs with every function but the top level compiled to
// native code (generic.ts)
import { NO_NATIVE } from '../src/index.ts';
import { programsTest } from './generic.ts';

programsTest('native', NO_NATIVE);
