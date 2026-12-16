import assert from 'node:assert/strict';
import { application, deploy, serve } from '../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs';
import { observe } from './01-ledger.mjs';

const [mode,trial,strategy,file] = process.argv.slice(2);
const trace = strategy === 'diagnostic';
assert(['diagnostic','vm','entry','selected','both'].includes(strategy));
if (trace) assert.equal(trial,'check');
const include = strategy === 'selected' ? e => e.file === file :
  strategy === 'both' ? e => e.file === file || application(e) : application;
await serve(mode,trial,(session,engine,selected) => {
  deploy(session,engine,selected,include);
  if (trace) return observe(session);
});
