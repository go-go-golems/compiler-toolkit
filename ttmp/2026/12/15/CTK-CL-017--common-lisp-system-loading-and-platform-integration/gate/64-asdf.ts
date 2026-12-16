import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import pinned, { data, scripts } from './61-pinned.ts';

export default (g: GateConfig) => {
  pinned(g);
  const tests = ['apps/common-lisp/test/compiler-interface.test.ts', 'apps/common-lisp/test/systems.test.ts', 'apps/common-lisp/test/files.test.ts', 'apps/common-lisp/test/expansion.test.ts'];
  const check = NODE.join(' ') + ' --test ' + tests.join(' ');
  g.suite({
    name: 'cl/asdf-interface', what: 'Standard compilation units and compiler interface',
    cwd: '.', argv: ['bash', '-ec', check + ' && TK_CHECKS=1 ' + check], report: 'exit',
    arch: ['x64','arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp','packages/toolkit','packages/mid','packages/run','packages/backend'],
    inputs: { paths: tests, tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/asdf-interface'], when: 'reached', strength: 'required',
    why: 'Check WITH-COMPILATION-UNIT and nested COMPILE behavior' });
  function suite(entry: string, script: string, what: string, args: string[] = [], reference = false) {
    const name = 'cl/asdf-' + entry;
    const argv = [...NODE, scripts + script + '.mjs', '{thirdParty}/' + data, ...args];
    const native = args.includes('--native'), upstream = args.includes('--upstream');
    // The VM file groups needed ~25 Gate minutes in the first mode.
    // The verbose sweep needed ~24 more for its second probability.
    // Five such groups plus file tests, twice, can exceed the initial
    // 240 min allowance. Reserve one such budget per VM mode. Keep
    // the larger native allowance from the report workload.
    const full = upstream && !args.includes('--files') && !args.includes('--sweep');
    const scale = full ? (native ? 4 : 2) : 1;
    const workspaces = ['apps/common-lisp','packages/toolkit','packages/mid'];
    if (native) workspaces.push('packages/run', 'packages/backend');
    const paths = [scripts + '20-fixture.mjs', scripts + script + '.mjs'];
    if (['boot', 'resume', 'sample'].includes(entry)) paths.push(scripts + 'sample/*');
    if (upstream) paths.push(scripts + '12-gray-port.mjs');
    if (reference || script === '26-application') paths.push(scripts + '20-reference.mjs');
    if (reference) paths.push(scripts + script.slice(0, 2) + '-reference.lisp');
    if (script === '26-application') paths.push('apps/common-lisp/examples/event-report/*');
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: reference || args.includes('--sweep') ? argv : ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'two-modes', ...argv],
      arch: reference ? ['x64'] : ['x64','arm64'], jobs: 1,
      minutes: upstream ? scale * 60 : entry === 'native-events' ? 16 : native ? 6 : 2,
      timeout: upstream ? scale * 240 : entry === 'native-events' ? 60 : 20, fetch: [data], workspaces,
      inputs: { paths, tools: reference || native ? NATIVE_TOOLS : ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
  suite('resume', '24-resume', 'Restore a live ASDF system and invalidate same-date source and ASD edits');
  suite('edges', '22-edges', 'Compare ASDF graph invalidation to direct expansion-provider reuse');
  suite('sample', '21-sample', 'Exercise ASDF discovery, compilation, repeated loads and content-sensitive edits');
  suite('alexandria', '23-libraries', 'Compile Alexandria and run upstream RT in both test modes', ['alexandria']);
  suite('cl-ppcre', '23-libraries', 'Compile CL-PPCRE and check the scanner and capture packets', ['cl-ppcre']);
  suite('native-alexandria', '23-libraries', 'Compile Alexandria and its RT suite to native', ['alexandria', '--native']);
  suite('native-cl-ppcre', '23-libraries', 'Compile CL-PPCRE and its scanner to native', ['cl-ppcre', '--native']);
  suite('ppcre-files', '23-libraries', 'Exercise CL-PPCRE simple and Perl cases independently of the character sweep',
    ['cl-ppcre', '--upstream', '--files']);
  suite('native-ppcre-files', '23-libraries', 'Compile CL-PPCRE simple and Perl cases to native independently of the sweep',
    ['cl-ppcre', '--upstream', '--files', '--native']);
  suite('character-sweep', '23-libraries', 'Exercise the upstream optimized character tests independently',
    ['cl-ppcre', '--upstream', '--sweep']);
  suite('ppcre-upstream', '23-libraries', 'Run the complete upstream CL-PPCRE tests on the VM', ['cl-ppcre', '--upstream']);
  suite('native-ppcre-upstream', '23-libraries', 'Run the complete upstream CL-PPCRE tests natively', ['cl-ppcre', '--upstream', '--native']);
  suite('native-ppcre-preload', '23-libraries', 'Run native CL-PPCRE TEST-OP after a full explicit load',
    ['cl-ppcre', '--upstream', '--native', '--preload']);
  suite('events', '26-application', 'Rebuild the service latency report after a macro edit and restore it');
  suite('native-events', '26-application', 'Compile and run the latency report natively, then restore its session', ['--native']);
  suite('events-reference', '26-application', 'Compare both reports to a forced SBCL rebuild', ['--sbcl'], true);
  suite('reference', '23-reference', 'Compare ASDF pathnames and both upstream test operations on SBCL', [], true);
  suite('boot', '20-port', 'Observe real ASDF method dispatch in an isolated source registry');
};
