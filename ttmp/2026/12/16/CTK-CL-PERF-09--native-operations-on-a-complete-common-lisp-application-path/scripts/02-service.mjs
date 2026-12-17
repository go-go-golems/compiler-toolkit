// Fixed, census-derived entry set. The timed process never installs the ledger.
import assert from 'node:assert/strict';
import { native, onEntry } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { serve, deploy } from '../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs';
import { observe } from '../../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/01-ledger.mjs';

const [mode, trial, choice, list] = process.argv.slice(2);
const entries = JSON.parse(list);
const chars = choice === 'chars' || choice === 'all' || choice === 'leader-all';
const reads = choice === 'all' || choice === 'leader-all';
const allow = site => {
  // Keep independent whole-loop and kernel choices out of the ablation.
  if (site.kind !== 'call') return false;
  if (site.operator === 'SCHAR' || site.operator === 'SVREF') return reads;
  if (site.operator.startsWith('CHAR')) return chars;
  return true;
};
await serve(mode,trial,(session,engine,selected) => {
  if (choice === 'application') deploy(session,engine,selected);
  else if (choice !== 'vm') {
    assert.equal(engine,'entry');
    assert(entries.length);
    session.use(onEntry(native(nativeWindow).specialize(allow)).when(e =>
      entries.some(([file,start,id]) => e.file === file && e.start === start && e.id === id)));
  }
  if (trial === 'check') return observe(session);
});
