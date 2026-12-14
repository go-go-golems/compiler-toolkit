// build/build.ts — `npm run build -w apps/workbench`: dist/workbench.html, the whole workbench in one file (design `6):
// the page script inline, and as gzip+base64 blobs the compiler worker, the native backends' chunk, the runner worker,
// the C library (build/libc-pack.ts), the project index and each project group's files (build/projects.ts, from the
// pinned third-party cache). With --full, also dist/workbench-full.html, the same with Freedoom's WAD inside; with
// --core, also dist/workbench-core.html: the compiler, the C library and the small examples only (no SQLite, no Doom).
//
//   node --conditions=ctk-source --stack-size=4000 build/build.ts [--js | --typed | --languages | --full] [--core] [--out DIR] [--no-minify]

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packBlob, singleHtml } from '@go-go-golems/ctk-workbench/build';
import { gatherLanguages } from './language-projects.ts';
import { gatherJS } from './js-projects.ts';
import { gatherTyped } from './typed-projects.ts';
import { bundleLanguagesPage, bundleLanguagesWorker, bundleJSPage, bundleJSWorker, bundleTypedPage, bundleTypedWorker, bundleNative, bundlePage, bundleRunner, bundleWorker } from './bundle.ts';
import { buildLibcPack } from './libc-pack.ts';
import { freedoomWad, gatherProjects } from './projects.ts';
import type { PageIndex } from '../src/page.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

export interface BuildResult {
  html: string;
  full?: string;
  core?: string;
  /** sizes: each blob's bytes and packed (base64) length; the page script and the stylesheet, which are inline as they
   * are (`inline`: packed is their own length) */
  sizes: Record<string, { bytes: number; packed: number; inline?: boolean }>;
}

function commit(): string {
  try {
    const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: APP, encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain', '--', '.', '../../packages'], { cwd: APP, encoding: 'utf8' }).trim();
    return head + (dirty ? '+edits' : '');
  } catch {
    return 'unknown';
  }
}

export async function buildWorkbench(opts: { js?: boolean; typed?: boolean; languages?: boolean; out?: string; full?: boolean; core?: boolean; minify?: boolean; log?: (s: string) => void } = {}): Promise<BuildResult> {
  const log = opts.log ?? ((s: string) => console.error(s));
  const out = resolve(opts.out ?? join(APP, 'dist'));
  const minify = opts.minify !== false;
  const t0 = performance.now();
  const css = readFileSync(fileURLToPath(import.meta.resolve('@go-go-golems/ctk-workbench/workbench.css')), 'utf8');
  const blobs: Record<string, string> = {};
  const sizes: BuildResult['sizes'] = {};
  const about: Record<string, string> = {};
  const add = (id: string, data: string | Uint8Array, what: string) => {
    blobs[id] = packBlob(data);
    sizes[id] = { bytes: typeof data === 'string' ? Buffer.byteLength(data) : data.length, packed: blobs[id].length };
    about[id] = what;
  };
  const standalone = opts.languages ? ['Languages', 'languages', bundleLanguagesPage, bundleLanguagesWorker, gatherLanguages] as const
    : opts.typed ? ['Typed', 'typed', bundleTypedPage, bundleTypedWorker, gatherTyped] as const
    : opts.js ? ['JavaScript', 'js', bundleJSPage, bundleJSWorker, gatherJS] as const : null;
  if (standalone) {
    const [language, suffix, pageBundle, workerBundle, examples] = standalone;
    const [page, worker] = await Promise.all([pageBundle(minify), workerBundle(minify)]);
    add('worker', worker.code, language + ' compiler and runner');
    add('examples', JSON.stringify(examples()), language + ' examples and guides');
    sizes.page = { bytes: page.bytes, packed: page.bytes, inline: true };
    sizes.css = { bytes: Buffer.byteLength(css), packed: Buffer.byteLength(css), inline: true };
    const html = singleHtml({ title: `ctk ${language} workbench`, css, body: '<noscript>JavaScript required.</noscript>', blobs, scripts: [page.code] });
    mkdirSync(out, { recursive: true });
    const file = join(out, `workbench-${suffix}.html`);
    writeFileSync(file, html);
    log(`workbench: ${file}, ${Buffer.byteLength(html)} bytes (worker ${worker.bytes} bytes, packed ${blobs.worker.length} bytes)`);
    return { html: file, sizes };
  }
  const pack = buildLibcPack(log);
  const projects = gatherProjects(log);
  const [worker, native, runner, page] = await Promise.all([bundleWorker(minify), bundleNative(minify), bundleRunner(minify), bundlePage(minify)]);
  add('worker', worker.code, 'the compiler worker: ctk-c, the toolkit, mid, the Wasm backend');
  add('native', native.code, 'the x86-64, AArch64 and RV32 backends (loaded on first use)');
  add('runner', runner.code, 'the worker that runs programs (the WASI host)');
  add('libc', JSON.stringify(pack), `the C library: wasi-libc's ${pack.members.length} members and their headers, ${Object.keys(pack.files).length} files`);
  const groups = new Map<string, Record<string, string>>();
  for (const p of projects) if (p.blob) groups.set(p.blob, p.files);
  for (const [g, files] of groups) add(`files-${g}`, JSON.stringify(files), `${g}: ${Object.keys(files).length} files`);
  const index: PageIndex = {
    build: { at: new Date().toISOString(), commit: commit(), full: false },
    projects: projects.map(p => ({
      spec: p.spec,
      blob: p.blob,
      size: { files: Object.keys(p.files).length, bytes: Object.values(p.files).reduce((n, t) => n + t.length, 0) },
      ...(p.blob ? {} : { files: p.files }),
    })),
    blobs: {},
  };
  /** the index for a page: with the projects whose files it carries (core: only those inline, the examples) */
  const indexBlob = (full: boolean, core = false) => {
    // a blob's gzip bytes are 3/4 of its base64 text; the inline script and stylesheet are in the page unpacked
    const kept = Object.entries(sizes).filter(([k]) => !core || !k.startsWith('files-'));
    const ix: PageIndex = {
      ...index,
      projects: core ? index.projects.filter(p => !p.blob) : index.projects,
      build: { ...index.build, full },
      blobs: Object.fromEntries(kept.map(([k, s]) => [k, { ...s, packed: s.inline ? s.bytes : Math.round((s.packed * 3) / 4), about: about[k] }])),
    };
    return packBlob(JSON.stringify(ix));
  };
  sizes.page = { bytes: Buffer.byteLength(page.code), packed: Buffer.byteLength(page.code), inline: true };
  about.page = 'the page script (inline, unpacked)';
  sizes.css = { bytes: Buffer.byteLength(css), packed: Buffer.byteLength(css), inline: true };
  about.css = 'the stylesheet (inline, unpacked)';
  const make = (full: boolean, extra: Record<string, string>, core = false) =>
    singleHtml({
      title: 'ctk workbench',
      css,
      body: '<noscript>The workbench is a script: it needs JavaScript.</noscript>',
      blobs: { index: indexBlob(full, core), ...(core ? Object.fromEntries(Object.entries(blobs).filter(([k]) => !k.startsWith('files-'))) : blobs), ...extra },
      scripts: [page.code],
    });
  mkdirSync(out, { recursive: true });
  const html = make(false, {});
  const file = join(out, 'workbench.html');
  writeFileSync(file, html);
  const res: BuildResult = { html: file, sizes };
  const kib = (n: number) => `${Math.round(n / 1024)} KiB`;
  log(`workbench: ${file}, ${kib(Buffer.byteLength(html))} (${Object.entries(sizes).map(([k, s]) => `${k} ${kib(s.bytes)}→${kib(s.packed)}`).join(', ')}) in ${Math.round(performance.now() - t0)} ms`);
  if (opts.full) {
    const wad = readFileSync(freedoomWad());
    const ext = packBlob(wad);
    const fullHtml = make(true, { 'external-freedoom1.wad': ext });
    res.full = join(out, 'workbench-full.html');
    writeFileSync(res.full, fullHtml);
    log(`workbench: ${res.full}, ${kib(Buffer.byteLength(fullHtml))} (freedoom1.wad ${kib(wad.length)}→${kib(ext.length)})`);
  }
  if (opts.core) {
    const coreHtml = make(false, {}, true);
    res.core = join(out, 'workbench-core.html');
    writeFileSync(res.core, coreHtml);
    log(`workbench: ${res.core}, ${kib(Buffer.byteLength(coreHtml))} (the examples only)`);
  }
  return res;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--out');
  await buildWorkbench({ languages: argv.includes('--languages'), js: argv.includes('--js'), typed: argv.includes('--typed'), full: argv.includes('--full'), core: argv.includes('--core'), minify: !argv.includes('--no-minify'), out: at >= 0 ? argv[at + 1] : undefined });
}
