// guarded-bailouts.test.ts — corpus programs whose guards are made to fail whatever their values: every one (the
// profile of Smis only, so that every value a profile can narrow has a guard), or about one in three, chosen by a seed,
// under the collector's stress mode. Every bailout goes on in its function's generic region. See guarded.ts.
import { adversarialProfile } from '../src/index.ts';
import { guardedTests } from './guarded.ts';

guardedTests([
  ['every guard failing', own => ({ profile: adversarialProfile(own, ['smi']), bailouts: 'all' })],
  ['guards failing by a seed, collecting every 5th allocation', (own, k) => ({ profile: adversarialProfile(own, ['smi']), bailouts: { seed: k }, gc: { interval: 5 } })],
]);
