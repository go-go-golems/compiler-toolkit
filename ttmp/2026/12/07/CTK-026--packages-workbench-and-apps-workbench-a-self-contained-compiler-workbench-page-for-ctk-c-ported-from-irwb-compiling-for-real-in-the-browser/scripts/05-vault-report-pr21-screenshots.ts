// 05-vault-report-pr21-screenshots.ts — screenshots of the built workbench page for the PR #21 vault report, and the
// numbers behind them (JSON on stdout). Uses the workbench's own DevTools client (apps/workbench/build/cdp.ts) and
// opens dist/workbench-full.html from file://, as a user would. Build first: npm run build -w apps/workbench -- --full.
//
//   node 05-vault-report-pr21-screenshots.ts <workbench worktree> <out dir>
//
// Shots: (1) loops.c, sum_squares, the IR diff at mid/inline, with Passes and the x86-64 output (the "compiler"
// layout); (2) fib.c, gcd, a remainder selected in the optimized IR and its lineage; (3) Doom compiled and running,
// with R_DrawColumn's source and IR beside it (the "run" layout).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [wt, outArg] = process.argv.slice(2);
if (!wt || !outArg) throw new Error('usage: 05-vault-report-pr21-screenshots.ts <workbench worktree> <out dir>');
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const { Browser } = await import(pathToFileURL(join(resolve(wt), 'apps/workbench/build/cdp.ts')).href);
const page_url = pathToFileURL(join(resolve(wt), 'apps/workbench/dist/workbench-full.html')).href;

const W = 1680;
const H = 980;
const facts: Record<string, unknown> = {};

const b = await Browser.launch([`--window-size=${W},${H}`]);
try {
  const page = await b.newPage();
  await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  const shot = async (name: string) => {
    await new Promise(r => setTimeout(r, 600));
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, name), Buffer.from(data, 'base64'));
    console.error(`wrote ${name}`);
  };
  const open = async (id: string, layout: string) => {
    await page.eval(`workbench.openProject(${JSON.stringify(id)}, { quiet: true, layout: false }).then(() => (workbench.dock.applyLayout(${JSON.stringify(layout)}), 1))`);
    return page.eval(`workbench.compile().then(s => ({ ok: s.ok, ms: Math.round(s.ms), fns: s.functions.length, stats: s.stats }))`, 300000);
  };

  await page.goto(page_url + '#loops');
  await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 60000);

  // (1) loops: the IR diff of sum_squares at the inline step
  facts.loops = await open('loops', 'compiler');
  await page.eval(`workbench.output('x64').then(() => 1)`, 120000);
  facts.loopsSteps = await page.eval(`(() => {
    const S = workbench.S; S.fn = 'sum_squares'; S.target = 'x64';
    const steps = workbench.steps('sum_squares');
    const k = steps.findIndex(s => s.stage === 'inline' && s.changed);
    S.step.set('sum_squares', k); S.diff = true;
    workbench.open('passes'); workbench.open('ir'); workbench.open('output');
    workbench.emit('fn', 'step', 'diff', 'output');
    return { inlineStep: k, steps: steps.map(s => [s.group, s.stage, s.changed ? (s.ir ? s.ir.lines.length : 'changed') : '-']) };
  })()`);
  await shot('ctk-pr21-ir-diff.png');

  // (2) fib: lineage of gcd's remainder in the optimized IR (the Wasm target, so the IR view stays on mid's steps)
  await page.eval(`(workbench.S.target = 'wasm', 1)`);
  facts.fib = await open('fib', 'compiler');
  facts.gcd = await page.eval(`(async () => {
    const S = workbench.S; S.fn = 'gcd'; S.diff = false;
    const steps = workbench.steps('gcd');
    const k = steps.map((s, i) => (s.group === 'mid' && s.ir ? i : -1)).filter(i => i >= 0).pop();
    S.step.set('gcd', k);
    workbench.emit('fn', 'step', 'diff');
    const last = steps[k].ir;
    const line = last.lines.find(l => l.ref && /rem_u/.test(l.text));
    await workbench.select('mid', 'gcd', line.ref);
    workbench.open('lineage'); workbench.open('ir'); workbench.open('passes');
    workbench.emit('select');
    return { ref: line.ref, text: line.text, loc: line.loc, steps: steps.map(s => [s.group, s.stage, s.changed]), lineage: S.lineage };
  })()`);
  await shot('ctk-pr21-lineage.png');

  // (3) Doom: compile and run, R_DrawColumn beside it
  facts.doom = await open('doom', 'run');
  await page.eval(`(workbench.open('run'), document.querySelector('.runview [data-run]').click(), 1)`);
  await page.waitFor('window.doom && window.doom.frames >= 120', 180000);
  await page.eval(`(() => { workbench.S.fn = 'R_DrawColumn'; workbench.open('source'); workbench.open('ir'); workbench.emit('fn', 'step'); return 1; })()`);
  await page.waitFor('window.doom && window.doom.frames >= 200', 180000);
  facts.doomRun = await page.eval('({ frames: doom.frames, hash: doom.hash, exited: doom.exited })');
  await shot('ctk-pr21-doom.png');

  facts.console = page.console.filter((c: { type: string }) => c.type === 'exception' || c.type === 'error' || c.type.startsWith('log-error'));
  facts.peakRendererMiB = b.peakMemory().filter((m: { type: string }) => m.type === 'renderer').map((m: { kib: number }) => Math.round(m.kib / 1024));
} finally {
  await b.close();
}
console.log(JSON.stringify(facts, null, 1));
// node keeps running after close() (a handle stays open); the results are written
process.exit(0);
