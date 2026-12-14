// Chromium runs in local --here jobs. Build each page from this checkout before exercising it.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const smoke = 'ttmp/2026/12/13/CTK-LAB-001--resumable-optimization-and-an-interactive-compiler-workbench/scripts/03-lab-browser.ts';
  for (const lang of ['js', 'typed', 'c']) {
    const name = 'browser/lab-' + lang;
    const libc = lang === 'c' ? `node --conditions=ctk-source --input-type=module -e "import {fetchPinned,WASI_LIBC} from './apps/c/libc/fetch.ts'; console.log(fetchPinned(WASI_LIBC))" && ` : '';
    const build = lang === 'c' ? '--full --core' : '--' + lang;
    const check = lang === 'c' ? 'npm run smoke -w apps/workbench' :
      'node --conditions=ctk-source ' + smoke + ' ' + lang + (lang === 'js' ? ' && npm run smoke -w apps/workbench -- --js' : '');
    g.suite({
      name, what: 'Lab in Chromium, ' + lang, cwd: '.',
      argv: ['bash', '-ec', libc + 'npm run build -w apps/workbench -- ' + build + ' && ' + check],
      report: 'exit', arch: ['x64'], jobs: 1, minutes: lang === 'c' ? 6 : 1, timeout: 30,
      workspaces: ['apps/workbench'],
      inputs: { paths: [smoke], unenforced: 'Local Playwright Chromium, external browser profile and pinned C sources' },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Local lab integration in Chromium' });
  }
};
