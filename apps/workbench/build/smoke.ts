// build/smoke.ts — `npm run smoke -w apps/workbench`: the built page (npm run build -- --full --core first) in headless
// Chromium, served (build/serve.ts) and from file://. In each: compile and run the hello example; compile Doom and run
// frames (served: the WAD from beside the page; from file://: workbench-full.html's own copy); compile SQLite and run
// a query in its console; open the x86-64 output. Exceptions, CSP violations and console errors fail it. Not in the
// gate (it needs Chromium: build/cdp.ts finds Playwright's).
//
//   node --conditions=ctk-source build/smoke.ts [--only served|file] [--skip doom,sqlite,core]
// With workbench-core.html built (--core), it also opens that page from file://, compiles and runs hello.

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser } from './cdp.ts';
import type { Page } from './cdp.ts';
import { serve } from './serve.ts';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const argv = process.argv.slice(2);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null;
const skip = new Set(argv.includes('--skip') ? argv[argv.indexOf('--skip') + 1].split(',') : []);

let failures = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures++;
};

/** open a project, compile it; the summary's gist */
async function compile(page: Page, id: string): Promise<{ ok: boolean; ms: number; fns: number; err?: string }> {
  await page.eval(`workbench.openProject(${JSON.stringify(id)}, { quiet: true, layout: false }).then(() => 1)`);
  return page.eval(`workbench.compile().then(s => ({ ok: s.ok, ms: s.ms, fns: s.functions.length, err: s.ok ? undefined : JSON.stringify(s.diagnostics.slice(0, 2)) }))`, 300000);
}
/** click the Run view's Run button */
async function run(page: Page): Promise<void> {
  await page.eval(`(workbench.open('run'), document.querySelector('.runview [data-run]').click(), 1)`);
}
const termText = (page: Page) => page.eval<string>(`document.querySelector('.runview .term-out')?.textContent ?? ''`);

async function session(label: string, url: (file: string) => string): Promise<void> {
  const b = await Browser.launch();
  try {
    const page = await b.newPage();
    const t0 = performance.now();
    await page.goto(url('workbench.html') + '#hello');
    await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 60000);
    console.log(`${label}: page up in ${Math.round(performance.now() - t0)} ms`);
    // the header's menus: the target menu is filled, and the project menu opens on top (not clipped by the header)
    const sel = await page.eval<{ n: number; disabled: boolean }>(`(() => { const s = document.getElementById('targetSel'); return { n: s.options.length, disabled: s.disabled }; })()`);
    check(sel.n >= 2 && !sel.disabled, `${label}: the target menu has ${sel.n} targets before any compile`);
    const menu = await page.eval<{ shown: boolean; onTop: boolean; items: number }>(
      `(() => { document.getElementById('projBtn').click(); const m = document.getElementById('projMenu'); const r = m.getBoundingClientRect(); const at = document.elementFromPoint(r.x + 30, r.y + Math.min(60, r.height / 2)); const o = { shown: !m.hidden && r.height > 50, onTop: !!at && m.contains(at), items: m.querySelectorAll('[data-project]').length }; document.getElementById('projBtn').click(); return o; })()`,
    );
    check(menu.shown && menu.onTop && menu.items >= 6, `${label}: the project menu opens on top of the page (${menu.items} projects)`);
    const h = await compile(page, 'hello');
    check(h.ok && h.fns > 10, `${label}: hello compiles (${Math.round(h.ms)} ms, ${h.fns} functions)${h.err ? ` ${h.err}` : ''}`);
    await run(page);
    await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')`, 60000);
    const out = await termText(page);
    check(out.includes('hello from ctk-c, 2 arguments') && out.includes('  two'), `${label}: hello runs: ${JSON.stringify(out.split('\n').slice(1, 3))}`);
    // PR #21 review: an edit takes effect at once (Run right after typing uses it), and one made while a compile runs
    // is not lost when the compile ends (the result stays stale, so Run compiles again)
    const typeInto = (from: string, to: string) =>
      `(() => { const ta = document.querySelector('.ed textarea, textarea.bigedit'); ta.value = ta.value.replace(${JSON.stringify(from)}, ${JSON.stringify(to)}); ta.dispatchEvent(new Event('input')); return 1; })()`;
    await page.eval(`(workbench.S.edit = 'hello.c', workbench.open('editor'), workbench.emit('editor'), 1)`);
    await page.waitFor(`document.querySelector('.ed textarea, textarea.bigedit')`, 10000);
    await page.eval(typeInto('hello from ctk-c', 'edited at once'));
    await run(page);
    await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')`, 60000).catch(() => null);
    const e1 = await termText(page);
    check(e1.includes('edited at once'), `${label}: Run right after typing uses the edit: ${JSON.stringify(e1.split('\n').slice(1, 2))}`);
    await page.eval(`(workbench.open('editor'), workbench.emit('editor'), 1)`);
    await page.waitFor(`document.querySelector('.ed textarea, textarea.bigedit')`, 10000);
    const staleAfter = await page.eval<boolean>(
      `(() => { const c = workbench.compile(); ${typeInto('edited at once', 'edited during compile')}; return c.then(() => workbench.S.rev.stale); })()`,
      120000,
    );
    check(staleAfter, `${label}: an edit made during a compile leaves the result stale`);
    await run(page);
    await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('edited during compile')`, 60000).catch(() => null);
    const e2 = await termText(page);
    check(e2.includes('edited during compile'), `${label}: Run then compiles the edit: ${JSON.stringify(e2.split('\n').slice(1, 2))}`);
    const steps = await page.eval<number>(`Object.values(workbench.S.summary.trace.functions).reduce((n, s) => n + s.length, 0)`);
    check(steps > 10, `${label}: the trace has ${steps} steps`);
    const x64 = await page.eval<{ lines: number }>(`workbench.output('x64').then(o => ({ lines: o.text.split('\\n').length }))`, 120000);
    check(x64.lines > 100, `${label}: x86-64 output, ${x64.lines} lines`);
    // runtime profiling (CTK-028): the loops example compiled with block counts; its profile reaches the Profile view
    await page.eval(`workbench.openProject('loops', { quiet: true, layout: false }).then(() => (workbench.S.project.spec.compile.profile = 'blocks', 1))`);
    const lp = await page.eval<{ ok: boolean }>(`workbench.compile().then(s => ({ ok: s.ok }))`, 120000);
    await page.eval(`(workbench.S.profile = null, 1)`);
    await run(page);
    await page.waitFor('workbench.S.profile', 60000).catch(() => null);
    const prof = await page.eval<{ fns: number; lines: number; top: string } | null>(`workbench.S.profile && { fns: workbench.S.profile.data.functions.length, lines: workbench.S.profile.data.lines.length, top: workbench.S.profile.data.lines[0] ? workbench.S.profile.data.lines[0].file + ':' + workbench.S.profile.data.lines[0].line : '' }`);
    await page.eval(`(workbench.open('profile'), workbench.emit('profile'), 1)`);
    const rows = await page.eval<number>(`new Promise(ok => setTimeout(() => ok(document.querySelectorAll('.dock [data-pfn]').length), 200))`);
    check(lp.ok && !!prof && prof.fns > 0 && prof.lines > 0 && /loops\.c:/.test(prof.top) && rows > 0, `${label}: a profiled run's profile: ${JSON.stringify(prof)}, ${rows} rows in the Profile view`);
    await page.eval(`(workbench.S.project.spec.compile.profile = '', 1)`);
    const fr = await compile(page, 'freestanding');
    await run(page);
    await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')`, 30000);
    const fo = await termText(page);
    check(fr.ok && fo.includes('add(2, 3) = 5') && fo.includes('popcount(255) = 8'), `${label}: freestanding exports: ${JSON.stringify(fo.split('\n').slice(1, 5))}`);
    if (!skip.has('sqlite')) {
      const s = await compile(page, 'sqlite');
      check(s.ok, `${label}: SQLite compiles (${Math.round(s.ms)} ms, ${s.fns} functions)${s.err ? ` ${s.err}` : ''}`);
      await run(page);
      await page.waitFor(`document.querySelector('.runview .term-in input')`, 120000);
      await page.eval(`(() => { const i = document.querySelector('.runview .term-in input'); i.value = "CREATE TABLE t(a, b); INSERT INTO t VALUES (1, 'x'), (2, 'y'), (39, 'z'); SELECT sum(a), group_concat(b, '') FROM t;"; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); return 1; })()`);
      await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('42|xyz')`, 60000).catch(() => null);
      const so = await termText(page);
      check(so.includes('42|xyz'), `${label}: SQLite answers a query: ${JSON.stringify(so.split('\n').filter(Boolean).slice(-2))}`);
      // PR #24 review: "Run again" on a profiled, still-running session; the old session's end must not disable the new
      // one's Stop button or write [stopped] into its terminal
      await page.eval(`(workbench.S.project.spec.compile.profile = 'calls', workbench.S.rev.edit(), 1)`);
      await run(page);
      await page.waitFor(`document.querySelector('.runview .term-in input')`, 120000);
      await page.eval(`(document.querySelector('.runview [data-run]').click(), 1)`);
      await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('running sqlite') && document.querySelector('.runview .term-in input')`, 120000).catch(() => null);
      await new Promise(r => setTimeout(r, 600)); // past the old session's 300 ms wait for its counters
      const again = await page.eval<{ stop: boolean; text: string }>(`({ stop: !document.querySelector('.runview [data-stop]').disabled, text: document.querySelector('.runview .term-out').textContent })`);
      check(again.stop && !again.text.includes('[stopped]'), `${label}: Run again on a profiled session: Stop ${again.stop ? 'enabled' : 'DISABLED'}${again.text.includes('[stopped]') ? ', [stopped] in the new terminal' : ''}`);
      await page.eval(`(document.querySelector('.runview [data-stop]').click(), workbench.S.project.spec.compile.profile = '', workbench.S.rev.edit(), 1)`);
    }
    if (!skip.has('doom')) {
      // from file://, the WAD comes inside workbench-full.html; served, from beside the page
      if (label === 'file') {
        await page.goto(url('workbench-full.html') + '#doom');
        await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 60000);
      }
      const d = await compile(page, 'doom');
      check(d.ok, `${label}: Doom compiles (${Math.round(d.ms)} ms, ${d.fns} functions)${d.err ? ` ${d.err}` : ''}`);
      await run(page);
      await page.waitFor('window.doom && window.doom.frames >= 20', 120000).catch(() => null);
      const st = await page.eval<{ frames: number; hash: number; exited: number | null }>('window.doom ? { frames: doom.frames, hash: doom.hash, exited: doom.exited } : null');
      check(!!st && st.frames >= 20 && st.exited === null, `${label}: Doom runs: ${JSON.stringify(st)}`);
    }
    const bad = page.console.filter(c => c.type === 'exception' || c.type === 'error' || c.type === 'log-error');
    check(!bad.length, `${label}: no exceptions or errors in the console${bad.length ? `: ${bad.map(c => c.text.slice(0, 200)).join(' | ')}` : ''}`);
    const mem = b.peakMemory().filter(m => m.type === 'renderer').map(m => Math.round(m.kib / 1024));
    console.log(`${label}: renderer peak RSS ${mem.join(', ')} MiB, ${Math.round((performance.now() - t0) / 1000)} s in all`);
  } finally {
    await b.close();
  }
}

if (!existsSync(join(DIST, 'workbench.html'))) throw new Error(`${DIST}/workbench.html: build first (npm run build -w apps/workbench -- --full)`);
if (only !== 'file') {
  const { server, url } = await serve(0);
  try {
    await session('served', f => `${url}/${f}`);
  } finally {
    server.close();
  }
}
if (only !== 'served') {
  if (!skip.has('doom') && !existsSync(join(DIST, 'workbench-full.html'))) throw new Error('workbench-full.html is missing: build with --full');
  await session('file', f => `file://${join(DIST, f)}`);
}
// workbench-core.html (build with --core): the examples only; it opens, compiles and runs hello from file://
if (!skip.has('core') && existsSync(join(DIST, 'workbench-core.html'))) {
  const b = await Browser.launch();
  try {
    const page = await b.newPage();
    await page.goto(`file://${join(DIST, 'workbench-core.html')}#hello`);
    await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 60000);
    const ids = await page.eval<string[]>('workbench.S.info.map(p => p.id)');
    check(!ids.includes('sqlite') && !ids.includes('doom') && ids.includes('hello'), `core: the examples only: ${ids.join(' ')}`);
    const h = await compile(page, 'hello');
    await run(page);
    await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')`, 60000).catch(() => null);
    const out = await termText(page);
    check(h.ok && out.includes('hello from ctk-c'), `core: hello compiles and runs: ${JSON.stringify(out.split('\n').slice(1, 2))}`);
    const bad = page.console.filter(c => c.type === 'exception' || c.type === 'error' || c.type === 'log-error');
    check(!bad.length, `core: no exceptions or errors in the console${bad.length ? `: ${bad.map(c => c.text.slice(0, 200)).join(' | ')}` : ''}`);
  } finally {
    await b.close();
  }
} else if (!skip.has('core')) console.log('core: workbench-core.html not built (--core): skipped');
console.log(failures ? `smoke: ${failures} failed` : 'smoke: all passed');
process.exit(failures ? 1 : 0);
