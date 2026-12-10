// guarded-wrong.test.ts — corpus programs compiled with deliberately wrong profiles (adversarialProfile): every value a
// profile can narrow made an int32, made a double, or a mix chosen by a seed. The guards fail wherever the run
// disagrees. See guarded.ts.
import { adversarialProfile } from '../src/index.ts';
import { guardedTests } from './guarded.ts';

guardedTests([
  ['a profile of Smis only', own => ({ profile: adversarialProfile(own, ['smi']) })],
  ['a profile of doubles only', own => ({ profile: adversarialProfile(own, ['heapnumber']) })],
  ['a seeded wrong profile', (own, k) => ({ profile: adversarialProfile(own, { seed: 7 + k }) })],
]);
