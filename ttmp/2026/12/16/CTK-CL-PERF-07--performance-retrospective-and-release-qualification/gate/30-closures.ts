import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const workspaces = ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];

export default (g: GateConfig) => {
  const name = 'cl/closures', what = 'Measure lexical function allocation and preserve escaped closures and dispatch';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: ['bash','-ec',
      '"$@" "$0/30-probe.mjs"; for engine in vm native; do for mode in control candidate; do ' +
      '"$@" "$0/31-study.mjs" "$engine" "$mode" off; TK_CHECKS=1 "$@" "$0/31-study.mjs" "$engine" "$mode" on; done; done',
      scripts, ...NODE],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:20, workspaces,
    inputs:{paths:[scripts+'30-*.mjs',scripts+'31-*','ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)}, tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  g.join('checkpoint',{suites:[name],when:'reached',strength:'required',why:what});
};
