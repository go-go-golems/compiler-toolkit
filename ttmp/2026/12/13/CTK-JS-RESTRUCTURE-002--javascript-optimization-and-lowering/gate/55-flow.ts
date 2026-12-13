import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

// Eight effect cases and fourteen profile cases independent of a pinned Node capture.
export default (g: GateConfig) => {
  const run = [...NODE, '--test', 'test/map-effects.test.ts', 'test/profile.test.ts'].join(' ');
  g.suite({
    name: 'js/flow', what: 'Profile algebra, recorder and speculative flow',
    cwd: 'apps/js', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    arch: ['x64'], report: 'node-test', jobs: 1, minutes: 1, timeout: 10, workspaces: ['apps/js'],
    expect: { 'checks-off': at(22), 'checks-on': at(22) }, tiers: ALL,
  });
  g.join('test', { suites: ['js/flow'], when: 'reached', strength: 'required', why: 'Profile and resume flow' });
  // Two stream cases, the native compiler bundle, seven trace and two retyping tests.
  const compile = [...NODE, '--test', '--test-concurrency=1', 'test/stream-program.test.ts', 'test/native-compiler.test.ts', 'test/stages.test.ts', 'test/retype.test.ts'].join(' ');
  g.suite({
    name: 'js/link', what: 'Whole and streaming compilation, exceptions, retyping and origin tracking',
    cwd: 'apps/js', argv: ['bash', '-ec', compile + ' && TK_CHECKS=1 ' + compile],
    arch: ['x64'], report: 'node-test', jobs: 1, minutes: 1, timeout: 10, workspaces: ['apps/js'],
    inputs: { tools: NATIVE_TOOLS },
    expect: { 'checks-off': at(12), 'checks-on': at(12) }, tiers: ALL,
  });
  g.join('test', { suites: ['js/link'], when: 'reached', strength: 'required', why: 'Streaming and whole compilation share the runtime image and lowering' });
};
