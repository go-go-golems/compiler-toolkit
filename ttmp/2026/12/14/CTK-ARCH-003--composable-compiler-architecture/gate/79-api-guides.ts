import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const file = 'ttmp/2026/12/14/CTK-ARCH-003--composable-compiler-architecture/scripts/03-run-api-guides.mjs';
  const name = 'task/api-guides';
  g.suite({
    name, what: 'Exercise both API guides as JavaScript modules', cwd: '.',
    argv: [...NODE, file], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['packages/toolkit'],
    inputs: { paths: [file, 'packages/toolkit/docs/*.md'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Published toolkit examples must compose' });
  const order = 'ttmp/2026/12/14/CTK-ARCH-003--composable-compiler-architecture/scripts/06-output-order.mjs';
  g.suite({
    name: 'task/output-order', what: 'Inspect both assembly orders and compare with a sum', cwd: '.',
    argv: [...NODE, order], report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/halide'], inputs: { paths: [order], npm: true, tools: NATIVE_TOOLS },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['task/output-order'], when: 'reached', strength: 'required', why: 'Check target isolation' });
};
