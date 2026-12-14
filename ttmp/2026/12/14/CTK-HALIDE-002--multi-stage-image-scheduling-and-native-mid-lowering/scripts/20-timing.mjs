import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { compile, execute, nativeSession } from '@go-go-golems/ctk-halide';
import { NATIVE_DIR } from '@go-go-golems/ctk-run/instance';
import { buildWasiHost } from '@go-go-golems/ctk-run/native';

const fixtures = JSON.parse(readFileSync('apps/halide/test/pipelines.json', 'utf8'));
const { pipeline } = fixtures.images.find(x => x.name === 'directional');
// VGA grayscale. This workload shares P between the derivative and blur.
const shape = { width:640, height:480 };
const graph = compile(shape, {kind:'root'}, pipeline);
const { x0, x1, y0, y1 } = graph.get('domain').input;
const bytes = Uint8Array.from({length:(x1-x0)*(y1-y0)}, (_,i) => (i ^ (i >>> 8)) & 255);
const ref = execute(graph.get('plan'), bytes).output;
const digest = createHash('sha256').update(ref).digest('hex');
buildWasiHost(NATIVE_DIR);
const sessions = [];
try {
  for (const schedule of [{kind:'inline'}, {kind:'root'}, {kind:'rolling'}, {kind:'rolling',inline:['B','D']}]) {
    const start = performance.now();
    const plan = graph.set('schedule', schedule).get('plan');
    const program = graph.get('mid');
    const built = performance.now();
    const session = nativeSession(plan, program);
    const ready = performance.now();
    sessions.push({session, schedule, scratchBytes:plan.scratchBytes,
      midValues:program.ir.fns.reduce((n,f) => n+f.values().length,0),
      planAndLowerMs:built-start, nativeBuildMs:ready-built});
  }
  // Each schedule runs once early and once late. Include process creation,
  // host transfer and copying the exact typed output in every run.
  for (const {session,...meta} of [...sessions, ...sessions.slice().reverse()]) {
    const start = performance.now();
    const actual = session.run(bytes);
    const runMs = performance.now() - start;
    assert.deepEqual(actual,ref);
    console.log(JSON.stringify({study:'image',revision:process.argv[2],node:process.version,
      ...shape, ...meta, digest, runMs}));
  }
} finally {
  for (const {session} of sessions) session.close();
}
