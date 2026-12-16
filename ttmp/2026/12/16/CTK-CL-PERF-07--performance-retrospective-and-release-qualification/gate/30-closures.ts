import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const workspaces = ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];

export default (g: GateConfig) => {
  const name = 'cl/closures', what = 'Measure lexical function allocation and preserve escaped closures and dispatch';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: ['bash','-ec',
      '"$@" "$0/30-probe.mjs" && "$@" "$0/31-study.mjs" vm && "$@" "$0/31-study.mjs" native', scripts, ...NODE],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:20, workspaces,
    inputs:{paths:[scripts+'30-*.mjs',scripts+'31-*','ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)}, tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
