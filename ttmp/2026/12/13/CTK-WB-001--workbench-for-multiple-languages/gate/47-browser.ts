// Local Chromium and served + file: pages. Select one or both with --here --suites.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

export default (g: GateConfig) => {
  for (const lang of ['js','c']) {
    const name = 'browser/' + lang;
    const build = lang === 'js' ? '--js' : '--full --core';
    const smoke = lang === 'js' ? '--js' : '';
    const libc = lang === 'js' ? '' : `node --conditions=ctk-source --input-type=module -e "import {fetchPinned,WASI_LIBC} from './apps/c/libc/fetch.ts'; console.log(fetchPinned(WASI_LIBC))" && `;
    g.suite({
      name, what: 'Offline and HTTP workbench in Chromium', cwd: '.',
      argv: ['bash','-ec', libc + 'npm run build -w apps/workbench -- ' + build + ' && npm run smoke -w apps/workbench -- ' + smoke],
      report: 'exit', arch: ['x64'], jobs: 1, minutes: lang === 'js' ? 1 : 6, timeout: 30,
      workspaces: ['apps/workbench'],
      inputs: { unenforced: 'Local Playwright Chromium, external browser profile and pinned third-party C project downloads' },
      expect: {ok:at(1)}, tiers: ALL,
    });
    g.join('test', {suites:[name], when:'reached', strength:'required', why:'Local Chromium smoke run for ' + lang});
  }
};
