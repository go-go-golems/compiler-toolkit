// Untimed sensitivity check. All processes start from the same verified
// image. Replace only the dynamic random-state value before the service primer.
import assert from 'node:assert/strict';
import { restore } from '@go-go-golems/ctk-common-lisp';
import { serve } from '../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs';
import { observe } from '../../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/01-ledger.mjs';

const [engine, trial, text] = process.argv.slice(2);
assert.equal(engine, 'vm');
assert.equal(trial, 'check');
const counter = BigInt(text);
assert(counter >= 0n && counter < (1n << 64n));
await serve(engine, trial, observe, (bytes, configure) => {
  const app = restore(bytes, configure);
  app.evaluate('(setf cl:*random-state* #S(cl:random-state :counter ' + counter + '))');
  return app;
});
