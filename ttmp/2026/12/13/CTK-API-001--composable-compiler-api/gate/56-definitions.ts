import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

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
};
