import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
import pinned, { data, scripts } from './61-pinned.ts';

export default (g: GateConfig) => {
  pinned(g);
  const tests = ['apps/common-lisp/test/compiler-interface.test.ts', 'apps/common-lisp/test/systems.test.ts'];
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
  for (const entry of ['cold', 'sample']) {
    const name = 'cl/asdf-' + entry;
    const what = 'Use ASDF discovery, CTK compilation and the macro-consumer cache on SAMPLE';
    g.suite({
      name, what, cwd: '.', argv: [...NODE, scripts + '21-sample.mjs', '{thirdParty}/' + data,
        ...(entry === 'cold' ? ['--cold'] : [])], report: 'exit',
      arch: ['x64','arm64'], jobs: 1, minutes: 1, timeout: 20, fetch: [data],
      workspaces: ['apps/common-lisp','packages/toolkit','packages/mid'],
      inputs: { paths: [scripts + '20-*', scripts + '21-*', scripts + 'sample/*'], tools: ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
  const name = 'cl/asdf-boot';
  const what = 'Run UIOP and ASDF in CTK with an isolated source registry';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, scripts + '20-port.mjs', '{thirdParty}/' + data], report: 'exit',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20, fetch: [data],
    workspaces: ['apps/common-lisp','packages/toolkit','packages/mid'],
    inputs: { paths: [scripts + '20-*', scripts + 'sample/*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
