// 05-vault-report-pr24-screenshots.ts — screenshots of the built workbench for the PR #24 vault report, and the numbers
// shown in them (JSON on stdout). Uses the workbench's own DevTools client (apps/workbench/build/cdp.ts) and opens
// dist/workbench-full.html from file://, as a user would. Build first: npm run build -w apps/workbench -- --full.
//
//   node 05-vault-report-pr24-screenshots.ts <worktree> <out dir> [seconds of play, default 20]
//
// Doom is compiled with runtime profiling `blocks` (Settings → runtime profiling), run in the "run" layout with the
// perf overlay on, and after SECONDS of the title loop the Profile view takes a Snapshot. Shots: (1) the lines tab
// beside the running game and its overlay; (2) the functions tab.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [wt, outArg, secsArg] = process.argv.slice(2);
if (!wt || !outArg) throw new Error('usage: 05-vault-report-pr24-screenshots.ts <worktree> <out dir> [seconds]');
const out = resolve(outArg);
const secs = Number(secsArg ?? 20);
mkdirSync(out, { recursive: true });
const { Browser } = await import(pathToFileURL(join(resolve(wt), 'apps/workbench/build/cdp.ts')).href);
const pageUrl = pathToFileURL(join(resolve(wt), 'apps/workbench/dist/workbench-full.html')).href;

const W = 1680;
const H = 980;
const facts: Record<string, unknown> = {};

const b = await Browser.launch([`--window-size=${W},${H}`]);
try {
  const page = await b.newPage();
  await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  const shot = async (name: string) => {
    await new Promise(r => setTimeout(r, 700));
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, name), Buffer.from(data, 'base64'));
    console.error(`wrote ${name}`);
  };
  await page.goto(pageUrl + '#doom');
  await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 120000);
  // the overlay on (it is kept in localStorage; on is the default)
  await page.eval(`(localStorage.setItem('ctk-doom-hud', 'on'), 1)`);
  await page.eval(`workbench.openProject('doom', { quiet: true, layout: false }).then(() => (workbench.dock.applyLayout('run'), 1))`);
  await page.eval(`(workbench.S.project.spec.compile.profile = 'blocks', 1)`);
  facts.compile = await page.eval(`workbench.compile().then(s => ({ ok: s.ok, ms: Math.round(s.ms), fns: s.functions.length }))`, 600000);
  facts.wasm = await page.eval(`workbench.output('wasm').then(o => ({ ms: Math.round(o.ms), bytes: o.binary.length }))`, 300000);
  await page.eval(`(workbench.open('run'), document.querySelector('.runview [data-run]').click(), 1)`);
  await page.waitFor('window.doom && window.doom.frames >= 35', 180000);
  await new Promise(r => setTimeout(r, secs * 1000));
  // the Profile view: Snapshot reads the running program's counters
  await page.eval(`(workbench.open('profile'), workbench.S.profile = null, workbench.S.running.snapshot(), 1)`);
  await page.waitFor('workbench.S.profile', 30000);
  facts.perf = await page.eval(`({ frames: doom.frames, tics: doom.tics, perf: doom.perf ? JSON.parse(JSON.stringify(doom.perf)) : null })`);
  facts.profile = await page.eval(`(() => {
    const p = workbench.S.profile, d = p.data;
    const work = d.lines.reduce((n, l) => n + l.work, 0) || 1;
    return { what: p.what, functions: d.functions.length,
      topFunctions: d.functions.slice(0, 8).map(f => [f.name, f.calls]),
      topBlocks: d.blocks.slice(0, 5).map(x => [x.fn + ':' + x.block, x.count, x.values]),
      topLines: d.lines.slice(0, 10).map(l => [l.file + ':' + l.line, l.count, +(100 * l.work / work).toFixed(2)]) };
  })()`);
  const tab = (t: string) => page.eval(`(document.querySelector('[data-ptab="${t}"]').click(), 1)`);
  await tab('lines');
  await shot('ctk-pr24-profile-lines.png');
  await tab('functions');
  await shot('ctk-pr24-profile-functions.png');
  facts.console = page.console.filter((c: { type: string }) => c.type === 'exception' || c.type === 'error');
} finally {
  await b.close();
}
console.log(JSON.stringify(facts, null, 1));
// page.eval's timers and the socket may keep node alive after close(): the results are written
process.exit(0);
