// 02-standalone-timedemo.ts — CTK-028: Doom's timedemo in CTK-019's standalone browser page (apps/c/realworld/doom/web),
// in headless Chromium, with two builds of the same playable program (doomgeneric + doomgeneric_ctk.c, CMAP256):
//   ctkc    ctk-c's Wasm (apps/c/realworld/doom/build.ts, the optimizer on)
//   clang   clang --target=wasm32-wasip1 -O2 with the same flags, wasi-libc by clang, rust-lld (the harness's reference
//           build, apps/c/realworld/build.ts buildRef)
// Both are written to OUT (default /tmp/ctk028-doom); the page is served from a small server of this script's own
// (index.html, doom.js, wasi-host.js from the repository, the WASM and the WADs). Laptop, headless: rough numbers.
//
//   node --conditions=ctk-source --stack-size=4000 scripts/02-standalone-timedemo.ts [--out DIR] [--demo demo1] [--iwad freedoom1.wad] [--builds ctkc,clang] [--rounds 3]

import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join, resolve } from 'node:path';
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';
import { buildDoom } from '../../../../../../apps/c/realworld/doom/build.ts';
import { loadProject, programs } from '../../../../../../apps/c/realworld/manifest.ts';
import { buildRef, buildRefLibc } from '../../../../../../apps/c/realworld/build.ts';

const argv = process.argv.slice(2);
const opt = (name: string, d: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1]! : d);
const out = resolve(opt('--out', '/tmp/ctk028-doom'));
const demo = opt('--demo', 'demo1');
const iwad = opt('--iwad', 'freedoom1.wad');
const builds = opt('--builds', 'ctkc,clang').split(',');
const rounds = Number(opt('--rounds', '3'));
const REPO = resolve(import.meta.dirname, '../../../../../..');
const WEB = join(REPO, 'apps/c/realworld/doom/web');
mkdirSync(out, { recursive: true });

const wasm: Record<string, string> = {};
if (builds.includes('ctkc')) {
  const p = join(out, 'doom.wasm');
  if (!existsSync(p) || argv.includes('--rebuild')) await buildDoom(out, ['wasm']);
  wasm.ctkc = p;
}
if (builds.includes('clang')) {
  const p = join(out, 'clang-doom.wasm');
  if (!existsSync(p) || argv.includes('--rebuild')) {
    const proj = loadProject('doom');
    const base = programs(proj.m).find(x => x.name === 'doom')!;
    const prog = { ...base, name: 'doom-play', defines: { ...(base.defines ?? {}), CMAP256: '1' }, sources: base.sources.map(s => (s === 'ours:doomgeneric_ctk_headless.c' ? 'ours:doomgeneric_ctk.c' : s)) };
    const r = await buildRef(proj, prog, p, join(out, 'clang-obj'), await buildRefLibc());
    if (!r.ok) throw new Error(`clang: ${r.error}`);
    console.log(`clang: ${p}, ${r.bytes} bytes, ${Math.round(r.ms)} ms`);
  }
  wasm.clang = p;
}

const wads = join(loadProject('doom').extract, '1', 'freedoom-0.13.0');
let current = '';
const files: Record<string, [string, () => Buffer | string]> = {
  '/index.html': ['text/html', () => readFileSync(join(WEB, 'index.html'))],
  '/doom.js': ['text/javascript', () => readFileSync(join(WEB, 'doom.js'))],
  '/wasi-host.js': ['text/javascript', () => stripTypeScriptTypes(readFileSync(join(REPO, 'apps/c/src/run/wasi-host.ts'), 'utf8'))],
  '/doom.wasm': ['application/wasm', () => readFileSync(wasm[current]!)],
  [`/${iwad}`]: ['application/octet-stream', () => readFileSync(join(wads, iwad))],
};
const server = createServer((req, res) => {
  const f = files[new URL(req.url ?? '/', 'http://x').pathname];
  if (!f) return void res.writeHead(404).end();
  res.writeHead(200, { 'content-type': f[0], 'cache-control': 'no-store' }).end(f[1]());
});
await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
const port = (server.address() as { port: number }).port;

const b = await Browser.launch();
try {
  for (const name of Object.keys(wasm)) {
    current = name;
    for (let k = 0; k < rounds; k++) {
      const page = await b.newPage();
      await page.goto(`http://127.0.0.1:${port}/index.html?iwad=${iwad}&timedemo=${demo}`);
      await page.waitFor('window.doom && window.doom.timedemoMs', 600000);
      const r = await page.eval<{ frames: number; ms: number; status: string }>(`({ frames: doom.frames, ms: doom.timedemoMs, status: document.getElementById('status').textContent })`);
      const timed = /timed \d+ gametics in \d+ realtics \([\d.]+ fps\)/.exec(r.status)?.[0];
      console.log(`${name} round ${k + 1}: ${r.frames} frames in ${Math.round(r.ms)} ms of frames, ${((r.frames * 1000) / r.ms).toFixed(1)} frames/s (${(r.ms / r.frames).toFixed(3)} ms/frame); ${timed}`);
      await page.send('Page.close').catch(() => null);
    }
  }
} finally {
  await b.close();
  server.close();
}
// page.eval leaves its time-limit timers running: end the process
process.exit(0);
