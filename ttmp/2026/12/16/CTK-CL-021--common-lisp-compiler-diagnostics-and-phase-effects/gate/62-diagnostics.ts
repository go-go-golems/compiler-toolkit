import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

import pinned, { data, scripts as systems } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/scripts/';
export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  // Ticket files are present in an enforced job but g.inert(['ttmp/'])
  // omits them from the Git index used for reuse. Name the exact fixture
  // in argv so editing only the experiment changes the demand as well.
  function fixture(paths: string[]) {
    const inputs = paths.map(p => [p, readFileSync(g.root + '/' + p, 'utf8')]);
    return '--fixture=' + createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
  }
  function join(name: string, why: string) {
    for (const event of ['test', 'checkpoint'])
      g.join(event, { suites: [name], when: 'reached', strength: 'required', why });
  }
  const tests = ['compiler-interface', 'compile-file', 'condition-classes', 'recovery', 'recovery-macros']
    .map(file => 'apps/common-lisp/test/' + file + '.test.ts');
  const name = 'cl/diagnostic-focused', what = 'Check compiler diagnostic boundaries, recovery and handler dispatch';
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv: ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'both', ...NODE, '--test', ...tests],
    arch: ['x64','arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp','packages/toolkit','packages/mid','packages/run','packages/backend'],
    inputs: { paths: tests, tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  join(name, what);
  for (const sbcl of [false, true]) {
    const name = 'cl/diagnostic-observe' + (sbcl ? '-sbcl' : '');
    const what = 'Verify the local and outward compilation conditions of ' + (sbcl ? 'SBCL' : 'CTK');
    const paths = [scripts + '01-conditions.mjs', scripts + '01-conditions.lisp'];
    const argv = [...NODE, paths[0], fixture(paths)];
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: sbcl ? [...argv, '--sbcl'] : ['bash','-ec','"$@" && TK_CHECKS=1 "$@"','both', ...argv],
      arch: sbcl ? ['x64'] : ['x64','arm64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/common-lisp','packages/toolkit','packages/mid'],
      inputs: { paths, tools: sbcl ? NATIVE_TOOLS : ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    join(name, what);
  }
  for (const engine of ['vm', 'native', 'sbcl']) {
    const name = 'cl/diagnostic-schema-' + engine;
    const what = 'Verify generated receipt codecs and ASDF phase effects in ' + engine;
    const directory = scripts + 'receipt-wire/';
    const paths = [scripts + '02-schema.mjs', scripts + '02-reference.lisp', systems + '20-fixture.mjs',
      systems + '20-reference.mjs', ...readdirSync(g.root + '/' + directory).sort().map(name => directory + name)];
    const argv = [...NODE, paths[0], '{thirdParty}/' + data, '--' + engine, fixture(paths)];
    const sbcl = engine === 'sbcl';
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: sbcl ? argv : ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'both', ...argv],
      // The first local native restore passed Gate's third status update
      // before the end of one mode. Allow for both in the estimate.
      arch: sbcl ? ['x64'] : ['x64','arm64'], jobs: 1,
      minutes: engine === 'native' ? 6 : 2, timeout: 20, fetch: [data],
      workspaces: ['apps/common-lisp','packages/toolkit','packages/mid','packages/run','packages/backend'],
      inputs: { paths, tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    join(name, what);
  }
};
