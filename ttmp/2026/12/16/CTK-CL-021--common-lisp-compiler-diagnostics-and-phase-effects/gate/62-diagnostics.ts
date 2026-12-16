import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

import pinned, { data, scripts as systems } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/scripts/';
export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  for (const sbcl of [false, true]) {
    const name = 'cl/diagnostic-observe' + (sbcl ? '-sbcl' : '');
    const what = 'Observe the local and outward compilation conditions of ' + (sbcl ? 'SBCL' : 'CTK');
    const argv = [...NODE, scripts + '01-conditions.mjs'];
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: sbcl ? [...argv, '--sbcl'] : ['bash','-ec','"$@" && TK_CHECKS=1 "$@"','both', ...argv],
      arch: sbcl ? ['x64'] : ['x64','arm64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/common-lisp','packages/toolkit','packages/mid'],
      inputs: { paths: [scripts + '01-*'], tools: sbcl ? NATIVE_TOOLS : ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
  for (const engine of ['vm', 'native', 'sbcl']) {
    const name = 'cl/diagnostic-schema-' + engine;
    const what = 'Observe generated receipt codecs and ASDF phase effects in ' + engine;
    const argv = [...NODE, scripts + '02-schema.mjs', '{thirdParty}/' + data, '--' + engine];
    const sbcl = engine === 'sbcl';
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: sbcl ? argv : ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'both', ...argv],
      arch: sbcl ? ['x64'] : ['x64','arm64'], jobs: 1, minutes: 2, timeout: 20, fetch: [data],
      workspaces: ['apps/common-lisp','packages/toolkit','packages/mid','packages/run','packages/backend'],
      inputs: { paths: [scripts + '02-*', scripts + 'receipt-wire/*', systems + '20-*'], tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
