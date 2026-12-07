// 04-feasibility.ts — CTK-026 phase 1: time ctk-c compiling SQLite and Doom to Wasm in headless Chromium, inside a Web
// Worker started from a blob, in a page opened from file:// (the workbench's own setup), and record the renderer's peak
// memory. Usage (repository root; a laptop's numbers are rough):
//   node --conditions=ctk-source --stack-size=4000 <this> [doom,sqlite] [--stack-size=N (V8's, in the browser)]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { packBlob, singleHtml } from '@go-go-golems/ctk-workbench/build';
import { buildLibcPack } from '../../../../../../apps/workbench/build/libc-pack.ts';
import { gatherProjects } from '../../../../../../apps/workbench/build/projects.ts';
import { bundleNative, bundleWorker } from '../../../../../../apps/workbench/build/bundle.ts';
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';

const ids = (process.argv[2] ?? 'hello,doom,sqlite').split(',');
const v8 = process.argv.filter(a => a.startsWith('--js-flags=')).map(a => a);
const out = join(process.env['TMPDIR'] ?? '/tmp', 'ctk-wb-feasibility');
mkdirSync(out, { recursive: true });
const pack = buildLibcPack(console.log);
const projects: Record<string, unknown> = {};
for (const p of gatherProjects()) projects[p.spec.id] = { files: p.files, compile: p.spec.compile };
if (ids.includes('doom-x64')) projects['doom-x64'] = projects['doom'];
const [worker, native] = await Promise.all([bundleWorker(), bundleNative()]);
const page = await build({ entryPoints: [new URL('./03-feasibility-page.ts', import.meta.url).pathname], bundle: true, format: 'iife', platform: 'browser', target: ['es2022'], conditions: ['ctk-source'], minify: true, write: false });
const blobs = { worker: packBlob(worker.code), native: packBlob(native.code), libc: packBlob(JSON.stringify(pack)), projects: packBlob(JSON.stringify(projects)) };
const html = singleHtml({ title: 'feasibility', css: '', body: '<p>feasibility</p>', blobs, scripts: [page.outputFiles[0].text] });
const file = join(out, 'feasibility.html');
writeFileSync(file, html);
const kb = (n: number) => `${Math.round(n / 1024)} KiB`;
console.log(`worker ${kb(worker.bytes)} (${kb(blobs.worker.length * 0.75)} gz), native ${kb(native.bytes)} (${kb(blobs.native.length * 0.75)} gz), libc ${kb(blobs.libc.length * 0.75)} gz, html ${kb(html.length)}`);
for (const id of ids) {
  const b = await Browser.launch(v8);
  try {
    const page = await b.newPage();
    await page.goto(`file://${file}#${id}`);
    const t0 = performance.now();
    await page.waitFor('window.__feas && window.__feas.done', 900000);
    const f = await page.eval<any>('window.__feas');
    const mem = b.peakMemory().filter(m => m.type === 'renderer');
    console.log(`\n== ${id} (wall ${Math.round(performance.now() - t0)} ms, worker init ${Math.round(f.initMs)} ms)`);
    if (f.error) console.log('ERROR', f.error);
    for (const [k, r] of Object.entries<any>(f.results ?? {})) {
      console.log(`${k}: ok ${r.ok}, compile ${Math.round(r.compileMs)} ms (in worker ${Math.round(r.workerMs)}), wasm ${Math.round(r.wasmMs)} ms ${r.wasmBytes} B${r.x64Ms ? `, x64 ${Math.round(r.x64Ms)} ms ${r.x64Lines} lines` : ''}, ${JSON.stringify(r.stats)}`);
      if (!r.ok) console.log('  ', JSON.stringify(r.diag).slice(0, 800));
      const groups: Record<string, number> = {};
      for (const s of r.stages) groups[s.group] = (groups[s.group] ?? 0) + s.ms;
      console.log('   by group:', Object.entries(groups).map(([g, ms]) => `${g} ${Math.round(ms)}`).join(', '));
    }
    console.log(`   renderer peak RSS: ${mem.map(m => `${Math.round(m.kib / 1024)} MiB`).join(', ')}`);
    for (const c of page.console.filter(c => c.type === 'exception' || c.type === 'error')) console.log('   console', c.type, c.text.slice(0, 300));
  } finally {
    await b.close();
  }
}
