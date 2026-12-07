// 03-cpu-profile.ts — CTK-028: V8's sampling CPU profile of Doom in the built workbench (workbench-full.html), as
// Chrome DevTools' Performance panel would record it: does the profile name ctk-c's functions (the Wasm name
// section), and where does the time go? The workbench runs Doom in its runner worker, so the script attaches to the
// worker (Target.setAutoAttach, paused at its start) and starts the Profiler there before the worker runs.
//
//   node --conditions=ctk-source scripts/03-cpu-profile.ts [timedemo demo1 | play SECONDS] [--top 25] [--page PATH]
//
// Laptop, headless Chromium: the shares are what to read; absolute times are rough.

import { join, resolve } from 'node:path';
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';

const argv = process.argv.slice(2);
const opt = (name: string, d: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1]! : d);
const mode = argv[0] ?? 'timedemo';
const REPO = resolve(import.meta.dirname, '../../../../../..');
const pagePath = opt('--page', join(REPO, 'apps/workbench/dist/workbench-full.html'));
const top = Number(opt('--top', '25'));

const b = await Browser.launch();
try {
  const page = await b.newPage();
  await page.goto(`file://${pagePath}#doom`);
  await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 120000);
  await page.eval(`workbench.openProject('doom', { quiet: true, layout: false }).then(() => 1)`);
  const c = await page.eval<{ ok: boolean; ms: number }>(`workbench.compile().then(s => ({ ok: s.ok, ms: s.ms }))`, 600000);
  await page.eval(`workbench.output('wasm').then(() => 1)`, 300000);
  console.log(`compile: ok ${c.ok}, ${Math.round(c.ms)} ms`);
  // every worker the page starts from now on: paused until its profiler runs
  const workers: string[] = [];
  b.on('Target.attachedToTarget', (p: any, s?: string) => {
    if (s !== page.session || p.targetInfo.type !== 'worker') return;
    const ws = p.sessionId as string;
    workers.push(ws);
    void (async () => {
      await b.send('Profiler.enable', {}, ws);
      await b.send('Profiler.setSamplingInterval', { interval: 200 }, ws);
      await b.send('Profiler.start', {}, ws);
      await b.send('Runtime.runIfWaitingForDebugger', {}, ws);
    })().catch(() => null);
  });
  await page.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  if (mode === 'timedemo') await page.eval(`(workbench.S.project.spec.run.args = ['-iwad', 'freedoom1.wad', '-timedemo', ${JSON.stringify(argv[1] ?? 'demo1')}, '-nogui'], 1)`);
  await page.eval(`(workbench.open('run'), document.querySelector('.runview [data-run]').click(), 1)`);
  // a timedemo: stop at 6000 frames, before Doom's exit ends the worker (and its session)
  if (mode === 'timedemo') await page.waitFor('window.doom && window.doom.frames >= 6000', 600000);
  else {
    await page.waitFor('window.doom && window.doom.frames > 0', 120000);
    await new Promise(r => setTimeout(r, Number(argv[1] ?? 10) * 1000));
  }
  // the worker that ran Doom is the last one started (the compiler's worker started before the auto-attach)
  const ws = workers[workers.length - 1];
  if (!ws) throw new Error('no worker attached');
  const { profile } = await b.send<{ profile: { nodes: { id: number; callFrame: { functionName: string; url: string }; hitCount?: number; children?: number[] }[]; startTime: number; endTime: number; samples: number[]; timeDeltas: number[] } }>('Profiler.stop', {}, ws);
  // self time per function: each sample's node, weighted by the time to the next sample
  const byId = new Map(profile.nodes.map(n => [n.id, n]));
  const self = new Map<string, number>();
  let total = 0;
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i + 1] ?? 0;
    const n = byId.get(id)!;
    const name = n.callFrame.functionName || `(${n.callFrame.url ? 'anonymous' : 'program'})`;
    const kind = n.callFrame.url.startsWith('wasm://') ? ' [wasm]' : '';
    self.set(name + kind, (self.get(name + kind) ?? 0) + dt);
    total += dt;
  });
  const rows = [...self].sort((a, z) => z[1] - a[1]).slice(0, top);
  console.log(`${profile.samples.length} samples, ${(total / 1000).toFixed(0)} ms (self time, the worker's thread)`);
  for (const [name, us] of rows) console.log(`${((100 * us) / total).toFixed(1).padStart(5)}%  ${(us / 1000).toFixed(1).padStart(8)} ms  ${name}`);
  const named = [...self.keys()].filter(k => k.endsWith('[wasm]'));
  console.log(`Wasm functions in the profile: ${named.length}; by name: ${named.filter(k => !/^\$?f\d+ \[wasm\]$|^wasm-function\[\d+\]/.test(k)).length}`);
} finally {
  await b.close();
}
process.exit(0);
