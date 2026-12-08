// 07-vault-report-pr24-timedemo-wall.ts — the in-page timedemo timed from the page (PR #24 vault report, diary 02 Step 2).
// Clicks Run with -timedemo demo1 and polls doom.frames / doom.exited from the page every 5 ms, so the wall time from the
// first frame to the exit can be compared with the worker's own loop time (doom.timedemoMs) and Doom's realtics.
//
//   node --conditions=ctk-source 07-vault-report-pr24-timedemo-wall.ts <worktree>
//
// Build first: npm run build -w apps/workbench -- --full.

import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const wt = resolve(process.argv[2] ?? '.');
const { Browser } = await import(pathToFileURL(join(wt, 'apps/workbench/build/cdp.ts')).href);
const b = await Browser.launch([]);
try {
  const page = await b.newPage();
  await page.goto(pathToFileURL(join(wt, 'apps/workbench/dist/workbench-full.html')).href + '#doom');
  await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 120000);
  await page.eval(`workbench.openProject('doom', { quiet: true, layout: false }).then(() => 1)`);
  await page.eval(`workbench.compile().then(s => s.ok)`, 600000);
  await page.eval(`workbench.output('wasm').then(() => 1)`, 300000);
  await page.eval(`(workbench.S.project.spec.run.args = ['-iwad', 'freedoom1.wad', '-timedemo', 'demo1', '-nogui'], workbench.open('run'), 1)`);
  const r = await page.eval<any>(`new Promise(res => { const t0 = performance.now(); let first = null; document.querySelector('.runview [data-run]').click();
    const iv = setInterval(() => { if (first === null && window.doom && doom.frames > 0) first = performance.now() - t0;
      if (window.doom && doom.exited !== null) { clearInterval(iv); const out = document.querySelector('.runview .term-out')?.textContent ?? '';
        res({ wallMs: performance.now() - t0, firstFrameMs: first, timedemoMs: doom.timedemoMs, frames: doom.frames,
          timed: /timed \\d+ gametics in \\d+ realtics/.exec(out)?.[0], split: /timedemo: \\d+ frames.*/.exec(out)?.[0] }); } }, 5); })`, 600000);
  const realtics = Number(/in (\d+) realtics/.exec(r.timed ?? '')?.[1]);
  console.log(JSON.stringify(r, null, 1));
  console.log(`first frame to exit: ${(r.wallMs - r.firstFrameMs).toFixed(0)} ms; worker's loop: ${r.timedemoMs.toFixed(0)} ms; realtics: ${realtics} (${((realtics * 1000) / 35).toFixed(0)} ms); outside the loop: ${(r.wallMs - r.firstFrameMs - r.timedemoMs).toFixed(0)} ms`);
} finally {
  await b.close();
}
process.exit(0);
