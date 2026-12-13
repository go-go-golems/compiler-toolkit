import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

// The host runner is the gb-riscv32 qjs-run binary mentioned by toolkit/README.md.
// Supply it as qjs-run in the local gate's third-party directory.
export default (g: GateConfig) => {
  for (const mode of ['dist', 'quickjs']) {
    const name = 'definitions/' + mode;
    g.suite({
      name, what: 'Public toolkit API on ' + mode, cwd: 'packages/toolkit',
      argv: mode === 'dist' ? ['npm', 'run', 'test:dist']
        : ['env', 'QJS={thirdParty}/qjs-run', 'npm', 'run', 'test:quickjs'],
      arch: ['x64'], report: 'exit', jobs: 1, minutes: 1, timeout: 10, workspaces: ['packages/toolkit'],
      inputs: { npm: true }, data: mode === 'quickjs' ? ['qjs-run'] : [],
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Public builder and declaration cutover' });
  }
  const run = [...NODE, '--test', 'test/session.test.ts'].join(' ');
  g.suite({
    name: 'definitions/session', what: 'Profile reuse, JS inlining policy, inspection and completion', cwd: 'apps/js',
    argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run], arch: ['x64'], report: 'node-test',
    jobs: 1, minutes: 1, timeout: 10, workspaces: ['apps/js'],
    expect: { 'checks-off': at(2), 'checks-on': at(2) }, tiers: ALL,
  });
  g.join('test', { suites: ['definitions/session'], when: 'reached', strength: 'required', why: 'Real JS clients of the new definitions' });
};
