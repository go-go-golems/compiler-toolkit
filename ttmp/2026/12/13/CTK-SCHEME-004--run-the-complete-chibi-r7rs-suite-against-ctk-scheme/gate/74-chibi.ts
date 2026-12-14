import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/13/CTK-SCHEME-004--run-the-complete-chibi-r7rs-suite-against-ctk-scheme/scripts';
const rev = '3e5654a8226770679848c692fc14f228a8c57269';
const name = 'ctk-chibi-' + rev;
const sha = '70ee1d71f1f076b736dab1c7dfd036c80a02f8f34d1d4c42a949650c2a9fc6cb';
export default (g: GateConfig) => {
  g.dataPins(() => ({ [name]: sha }));
  g.fetch({ name, what: 'Chibi source for the R7RS reference run', argv: ['bash', scripts + '/fetch.sh', name, rev, sha] });
  g.suite({
    name: 'scheme/chibi-reference', what: 'Check Chibi assertions and record their expected values',
    cwd: '.', argv: ['bash', scripts + '/reference.sh', '{thirdParty}/' + name, sha, '{work}'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['apps/scheme'], fetch: [name],
    inputs: { paths: [scripts + '/**'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'scheme/chibi', what: 'Report CTK results for the pinned corpus',
    cwd: '.', argv: ['node', '--conditions=ctk-source', scripts + '/survey.ts'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['apps/scheme'], inputs: { paths: [scripts + '/**'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['scheme/chibi-reference', 'scheme/chibi'], when: 'reached', strength: 'required', why: 'Check the Chibi fixture' });
};
