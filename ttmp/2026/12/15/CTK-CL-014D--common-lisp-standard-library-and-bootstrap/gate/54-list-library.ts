import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap';

export default (g: GateConfig) => {
  for (const suffix of ['-probe', '']) {
    const name = 'cl/list-library' + suffix;
    g.suite({
      name, what: suffix ? 'Probe stack depth and Lisp list semantics' : 'List, tree, dispatch and trim operations with SBCL',
      cwd: '.', argv: [...NODE, ticket + '/scripts/30-library' + suffix + '.mjs'],
      report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
      inputs: { paths: [ticket + '/scripts/30-*', 'apps/common-lisp/lib/*.lisp', 'apps/common-lisp/test/library-lists*.test.ts', 'apps/common-lisp/test/places.test.ts', 'apps/common-lisp/test/pattern.test.ts'], tools: ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Check ordinary library semantics' });
  }
};
