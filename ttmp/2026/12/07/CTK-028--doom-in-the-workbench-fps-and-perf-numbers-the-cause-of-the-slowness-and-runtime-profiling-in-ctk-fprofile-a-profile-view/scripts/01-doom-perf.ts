// 01-doom-perf.ts — CTK-028: Doom's frame rate in the built workbench (workbench-full.html, from file://), measured in
// headless Chromium from outside the page, so it measures the page as it was before this ticket's changes and after.
//
// An init script wraps WebAssembly.instantiate: it times every call of the module's exports and imports (doom_tick,
// ctk_dg.draw_frame) and CanvasRenderingContext2D.putImageData, and counts requestAnimationFrame callbacks. Then:
//
//   play SECONDS     compile Doom, run it (the title screen's attract demo), measure SECONDS of play
//   wasm FILE        compile Doom and write the page's Wasm binary to FILE (to compare with the CLI's build)
//   timedemo DEMO    compile Doom, run it with -timedemo DEMO (the page's runner must support it), Doom's result line
//
// Laptop, headless Chromium: rough numbers only (timing proper is on uu).
//
//   node --conditions=ctk-source scripts/01-doom-perf.ts play 10 [--page PATH] [--flags "--x --y"] [--run-args "-iwad freedoom1.wad -warp 1 1"] [--profile calls|blocks|time]

import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';

const argv = process.argv.slice(2);
const opt = (name: string, d?: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : d);
const mode = argv[0] ?? 'play';
const REPO = resolve(import.meta.dirname, '../../../../../..');
const pagePath = opt('--page', join(REPO, 'apps/workbench/dist/workbench-full.html'))!;
const flags = (opt('--flags', '') ?? '').split(' ').filter(Boolean);
const runArgs = opt('--run-args');

const INIT = `(() => {
  const P = (window.__perf = { raf: 0, calls: {}, t0: performance.now() });
  const B = [1, 5, 17, 50, 1e9];
  const rec = (name, ms) => { const c = (P.calls[name] ??= { n: 0, ms: 0, max: 0, hist: [0, 0, 0, 0, 0] }); c.n++; c.ms += ms; if (ms > c.max) c.max = ms; c.hist[B.findIndex(b => ms < b)]++; };
  const wrap = (name, f) => function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { rec(name, performance.now() - t); } };
  const rAF = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb => rAF(t => { P.raf++; cb(t); });
  const put = CanvasRenderingContext2D.prototype.putImageData;
  const putW = wrap('putImageData', put);
  // the longest time between two frames put on the canvas (the screen shows nothing new in between)
  P.lastPut = 0; P.maxGap = 0;
  CanvasRenderingContext2D.prototype.putImageData = function (...a) { const t = performance.now(); if (P.lastPut && t - P.lastPut > P.maxGap) P.maxGap = t - P.lastPut; P.lastPut = t; return putW.apply(this, a); };
  const inst = WebAssembly.instantiate;
  WebAssembly.instantiate = async function (bytes, imports) {
    if (imports && imports.ctk_dg) {
      const dg = {};
      for (const [k, f] of Object.entries(imports.ctk_dg)) dg[k] = wrap('import:' + k, f);
      imports = { ...imports, ctk_dg: dg };
      const r = await inst.call(this, bytes, imports);
      const ex = {};
      for (const [k, f] of Object.entries(r.instance.exports)) ex[k] = typeof f === 'function' && k !== 'doom_state' ? wrap('export:' + k, f) : f;
      P.bytes = bytes.byteLength;
      return { module: r.module, instance: { exports: ex } };
    }
    return inst.call(this, bytes, imports);
  };
})();`;

/** the Profile view's data, as text: the top functions, blocks and lines */
function printProfile(p: any): void {
  const d = p.data;
  console.log(`profile: ${p.what}; ${d.functions.length} functions called`);
  const timed = d.functions.some((f: any) => f.selfNs !== undefined);
  const selfAll = d.functions.reduce((n: number, f: any) => n + Math.max(0, f.selfNs ?? 0), 0);
  for (const f of d.functions.slice(0, 15)) console.log(`  ${String(f.calls).padStart(10)}${timed ? ` ${(f.selfNs / 1e6).toFixed(1).padStart(9)} ms self (${((100 * Math.max(0, f.selfNs)) / selfAll).toFixed(1)}%) ${(f.inclNs / 1e6).toFixed(1).padStart(9)} ms incl` : ''}  ${f.name}`);
  const work = d.lines.reduce((n: number, l: any) => n + l.work, 0) || 1;
  for (const l of d.lines.slice(0, 12)) console.log(`  ${String(l.count).padStart(10)} ${((100 * l.work) / work).toFixed(1).padStart(5)}%  ${l.file}:${l.line}`);
}

const b = await Browser.launch(flags);
try {
  const page = await b.newPage();
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: INIT });
  await page.goto(`file://${pagePath}#doom`);
  await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 120000);
  await page.eval(`workbench.openProject('doom', { quiet: true, layout: false }).then(() => 1)`);
  const settings = await page.eval<unknown>(`({ compile: { optimize: workbench.S.project.spec.compile.optimize, options: workbench.S.project.spec.compile.options, trace: workbench.S.project.spec.compile.trace }, run: workbench.S.project.spec.run.args })`);
  console.log('settings', JSON.stringify(settings));
  const profile = opt('--profile');
  if (profile) await page.eval(`(workbench.S.project.spec.compile.profile = ${JSON.stringify(profile)}, 1)`);
  const c = await page.eval<{ ok: boolean; ms: number }>(`workbench.compile().then(s => ({ ok: s.ok, ms: s.ms }))`, 600000);
  console.log(`compile: ok ${c.ok}, ${Math.round(c.ms)} ms`);
  const w = await page.eval<{ ms: number; bytes: number }>(`workbench.output('wasm').then(o => ({ ms: o.ms, bytes: o.binary.length }))`, 300000);
  console.log(`wasm: ${w.bytes} bytes in ${Math.round(w.ms)} ms`);
  if (mode === 'wasm') {
    const b64 = await page.eval<string>(`workbench.output('wasm').then(o => { let s = ''; for (let i = 0; i < o.binary.length; i += 0x8000) s += String.fromCharCode(...o.binary.subarray(i, i + 0x8000)); return btoa(s); })`);
    writeFileSync(argv[1]!, Buffer.from(b64, 'base64'));
    console.log(`wrote ${argv[1]}`);
  } else if (mode === 'play') {
    const secs = Number(argv[1] ?? 10);
    if (runArgs) await page.eval(`(workbench.S.project.spec.run.args = ${JSON.stringify(runArgs.split(' '))}, 1)`);
    await page.eval(`(workbench.open('run'), document.querySelector('.runview [data-run]').click(), 1)`);
    await page.waitFor('window.doom && window.doom.frames >= 35', 120000);
    // a second of warm-up, then the window
    await new Promise(r => setTimeout(r, 1000));
    await page.eval('(__perf.maxGap = 0, 1)');
    const snap = `({ t: performance.now(), raf: __perf.raf, maxGap: __perf.maxGap, calls: JSON.parse(JSON.stringify(__perf.calls)), frames: doom.frames, tics: doom.tics, perf: doom.perf ? JSON.parse(JSON.stringify(doom.perf)) : null })`;
    const a = await page.eval<any>(snap);
    await new Promise(r => setTimeout(r, secs * 1000));
    const z = await page.eval<any>(snap);
    const dt = (z.t - a.t) / 1000;
    const per = (k: string) => {
      const x = z.calls[k] ?? { n: 0, ms: 0, max: 0 };
      const y = a.calls[k] ?? { n: 0, ms: 0 };
      return { n: x.n - y.n, ms: x.ms - y.ms, max: x.max, hist: (x.hist ?? []).map((h: number, i: number) => h - (y.hist?.[i] ?? 0)) };
    };
    const rows: [string, string][] = [
      ['seconds', dt.toFixed(2)],
      ['rAF callbacks/s', ((z.raf - a.raf) / dt).toFixed(1)],
      ['frames drawn/s (fps)', ((z.frames - a.frames) / dt).toFixed(1)],
      ['tics/s', ((z.tics - a.tics) / dt).toFixed(1)],
      ['longest time between two frames put, ms', z.maxGap.toFixed(1)],
    ];
    for (const k of Object.keys(z.calls).sort()) {
      const p = per(k);
      if (!p.n) continue;
      rows.push([`${k}: calls/s, ms/call, ms/s, max ms`, `${(p.n / dt).toFixed(1)}, ${(p.ms / p.n).toFixed(3)}, ${(p.ms / dt).toFixed(1)}, ${p.max.toFixed(2)}${k === 'export:doom_tick' ? `; calls <1/1-5/5-17/17-50/>50 ms: ${p.hist.join('/')}` : ''}`]);
    }
    for (const [k, v] of rows) console.log(`${k.padEnd(52)} ${v}`);
    if (z.perf) console.log('page perf', JSON.stringify(z.perf));
    if (profile) {
      await page.eval('(workbench.S.profile = null, workbench.S.running.snapshot(), 1)');
      await page.waitFor('workbench.S.profile', 30000);
      printProfile(await page.eval<any>('workbench.S.profile'));
    }
  } else if (mode === 'timedemo') {
    const demo = argv[1] ?? 'demo1';
    await page.eval(`(workbench.S.project.spec.run.args = ['-iwad', 'freedoom1.wad', '-timedemo', ${JSON.stringify(demo)}, '-nogui'], workbench.open('run'), document.querySelector('.runview [data-run]').click(), 1)`);
    await page.waitFor('window.doom && window.doom.exited !== null', 600000);
    const r = await page.eval<any>(`({ exited: doom.exited, frames: doom.frames, timedemoMs: doom.timedemoMs, out: document.querySelector('.runview .term-out')?.textContent ?? '' })`);
    const timed = /timed \d+ gametics in \d+ realtics \([\d.]+ fps\)/.exec(r.out)?.[0];
    const split = /timedemo: \d+ frames.*/.exec(r.out)?.[0];
    if (split) console.log(split);
    console.log(`timedemo ${demo}: exit ${r.exited}, ${r.frames} frames${r.timedemoMs ? ` in ${Math.round(r.timedemoMs)} ms of frames (${((r.frames * 1000) / r.timedemoMs).toFixed(1)} frames/s)` : ''}; ${timed}`);
    const calls = await page.eval<any>('__perf.calls');
    for (const k of Object.keys(calls).sort()) console.log(`  ${k}: ${calls[k].n} calls, ${calls[k].ms.toFixed(0)} ms`);
    if (profile) printProfile(await page.waitFor('workbench.S.profile', 30000).then(() => page.eval<any>('workbench.S.profile')));
  }
  const bad = page.console.filter(x => x.type === 'exception' || x.type === 'error');
  if (bad.length) console.log('console errors:', bad.map(x => x.text.slice(0, 200)).join(' | '));
} finally {
  await b.close();
}
// page.eval leaves its time-limit timers running: end the process
process.exit(0);
