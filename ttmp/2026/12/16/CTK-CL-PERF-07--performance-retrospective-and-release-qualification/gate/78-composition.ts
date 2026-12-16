import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import pinned, { data } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';
import { scripts as sample } from '../../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/gate/50-probe.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const shared = ['packages/run','packages/toolkit','packages/mid','packages/backend'];

export default (g: GateConfig) => {
  const name = 'run/match-windows', what = 'Compile both match decisions as independent owners of checked, reusable windows';
  const file = scripts + '20-match.mjs';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: ['bash', '-ec', '"$@"; TK_CHECKS=1 "$@"', 'match', ...NODE, file],
    arch: ['x64','arm64'], jobs: 1, minutes: 1, timeout: 20, tiers: ALL,
    workspaces: [...shared, 'apps/match'], inputs: { paths: [file], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) },
  });
  for (const event of ['test', 'checkpoint'])
    g.join(event, { suites: [name], when: 'reached', strength: 'required', why: what });

  if (!g.fetch.get(data)) pinned(g);
  const combined = 'cl/combined-receivers', reason = 'Restore ASDF and grouped call windows with reentry, two scanners and a new build';
  const paths = [scripts + '21-*', sample + '02-sample/*',
    'ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp',
    'ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/scripts/07-calls.lisp'];
  // Repeat the fresh-process product protocol once per toolkit checks setting.
  g.suite({
    name: combined, what: reason, cwd: '.', report: 'exit',
    argv: ['bash', '-ec', '"$@"; TK_CHECKS=1 "$@"', 'combined',
      'python3', '-B', scripts + '21-combined.py', '{thirdParty}/' + data],
    arch: ['x64','arm64'], jobs: 1, minutes: 2 * 3, timeout: 2 * 30, tiers: ALL,
    fetch: [data], workspaces: [...shared, 'apps/common-lisp'],
    inputs: { paths, tools: [...NATIVE_TOOLS, 'python3'], npm: true }, expect: { ok: at(1) },
  });
  for (const event of ['test', 'checkpoint'])
    g.join(event, { suites: [combined], when: 'reached', strength: 'required', why: reason });
};
