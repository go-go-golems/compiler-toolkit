import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { workspaces } from '../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/';

export default (g: GateConfig) => {
  const name = 'cl/deployment', what = 'Compile, transfer, recover and redefine a live raster application';
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv: ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'two-modes', ...NODE, scripts + '01-deployment.mjs'],
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20, workspaces,
    inputs: { paths: [scripts + '01-*'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
