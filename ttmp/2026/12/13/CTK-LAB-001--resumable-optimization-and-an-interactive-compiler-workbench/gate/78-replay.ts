import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const file = 'ttmp/2026/12/13/CTK-LAB-001--resumable-optimization-and-an-interactive-compiler-workbench/scripts/01-replay.mjs';
  g.suite({
    name: 'lab/replay', what: 'Typed O1 prefix reuse and attribute identity', cwd: '.',
    argv: [...NODE, file], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/typed'], inputs: { paths: [file], npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['lab/replay'], when: 'reached', strength: 'required', why: 'Measure prefix reuse on Typed constants' });
};
