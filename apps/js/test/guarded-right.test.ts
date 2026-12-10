// guarded-right.test.ts — corpus programs compiled with their own training run's profile, and so under the collector's
// stress mode (a collection every 7th allocation: the resume blocks box values, which may collect). See guarded.ts.
import { guardedTests } from './guarded.ts';

guardedTests([
  ['its own profile', own => ({ profile: own })],
  ['its own profile, collecting every 7th allocation', own => ({ profile: own, gc: { interval: 7 } })],
]);
