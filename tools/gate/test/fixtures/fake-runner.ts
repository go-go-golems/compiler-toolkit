// fake-runner.ts — a runner that fails on purpose, for the gate's fault-injection tests (test/faults.test.ts):
//
//   GATED_RESULTS=FILE node fake-runner.ts MODE [PIDFILE]
//
//   ok       writes items for keys a and b, 5 passed each
//   fail     writes records a (5 passed) and b (4 passed, 1 failed), exits 1 as a runner with a failure does
//   below    writes record a with 4 passed (its suite expects 5)
//   die      throws before writing anything (exit 1)
//   silent   exits 0 without writing anything
//   garbage  writes records that are not records
//   nodata   fails as the spec runner does when its data is missing
//   hang     starts a grandchild (its pid in PIDFILE) and sleeps: only a timeout ends it
//   orphan   starts a grandchild (its pid in PIDFILE), kills its own agent with SIGKILL (as the OOM killer would), and
//            sleeps: nothing of the agent's is left to stop it

import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [mode, pidfile] = process.argv.slice(2);
const records = process.env['GATED_RESULTS']!;
/** a key's counts as item lines: one per pass, failure and skip */
const write = (rs: { key: string; passed: number; failed: number; skipped: number }[]) => {
  const line = (key: string, i: number, outcome: string) => JSON.stringify({ schema: 'ctk-records/2', item: `${key}/${outcome}-${i}`, key, outcome, ms: 1 });
  const lines = rs.flatMap(r => [
    ...Array.from({ length: r.passed }, (_, i) => line(r.key, i, 'pass')),
    ...Array.from({ length: r.failed }, (_, i) => line(r.key, i, 'fail')),
    ...Array.from({ length: r.skipped }, (_, i) => line(r.key, i, 'skip')),
  ]);
  writeFileSync(records, lines.map(l => `${l}\n`).join(''));
};

switch (mode) {
  case 'ok':
    write([
      { key: 'a', passed: 5, failed: 0, skipped: 0 },
      { key: 'b', passed: 5, failed: 0, skipped: 1 },
    ]);
    break;
  case 'fail':
    write([
      { key: 'a', passed: 5, failed: 0, skipped: 0 },
      { key: 'b', passed: 4, failed: 1, skipped: 0 },
    ]);
    console.log('b: 1 failed');
    process.exitCode = 1;
    break;
  case 'below':
    write([{ key: 'a', passed: 4, failed: 0, skipped: 0 }]);
    break;
  case 'die':
    throw new Error('the runner died before reporting');
  case 'silent':
    break;
  case 'garbage':
    writeFileSync(records, '{"schema":"ctk-records/2","item":"a/1","key":"a","outcome":"pass","ms":1,"passed":"many"}\n');
    break;
  case 'nodata':
    throw new Error('no spec test data in /nowhere/v1: run `npm run spec:fetch -w apps/wasm` (or set CTK_SPEC_DIR)');
  case 'hang': {
    const g = spawn('sleep', ['1000'], { stdio: 'ignore' });
    writeFileSync(pidfile!, String(g.pid));
    console.log('hanging');
    setInterval(() => {}, 1000);
    break;
  }
  case 'orphan': {
    const g = spawn('sleep', ['1000'], { stdio: 'ignore' });
    writeFileSync(pidfile!, String(g.pid));
    process.kill(process.ppid, 'SIGKILL');
    setInterval(() => {}, 1000);
    break;
  }
  default:
    throw new Error(`unknown mode ${mode}`);
}
