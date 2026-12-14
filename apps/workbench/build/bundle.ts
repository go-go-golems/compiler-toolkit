// build/bundle.ts — the page's code, bundled with esbuild for the browser (ES2022, minified, IIFE):
//   worker   src/worker.ts: ctk-c, the toolkit, mid, the Wasm backend
//   native   src/native.ts: the x86-64, AArch64 and RV32 backends, loaded by the worker on demand; the toolkit and mid
//            are not in it but taken from the worker (globalThis.__ctkShared), so that both see one IR registry
//   page     src/page.ts: the shell, ctk-c's views and runners
//   runner   src/run-worker.ts: the worker that runs a compiled program (ctk-run's WASI host)
// The workspace's packages are bundled from their sources (the ctk-source condition).

import { tk } from '@go-go-golems/compiler-toolkit';
import { maxCallee, eliminateLoads } from '@go-go-golems/ctk-js/pipeline';
import { runtimeSources } from '@go-go-golems/ctk-js';
import { build } from 'esbuild';
import type { Plugin } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sourceMode = tk.param('mode').choice({
  body: { summary: 'Function body', detail: 'Return a result from the entry file.' },
  script: { summary: 'Script', detail: 'Use script scope and disallow a top-level return.' },
  modules: { summary: 'Modules', detail: 'Link imports against project files and show entry exports.' },
}).default('body').doc({ summary: 'Source mode' });

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

/** the packages the native chunk shares with the worker, and their names in globalThis.__ctkShared */
const SHARED: Record<string, string> = { '@go-go-golems/compiler-toolkit': 'toolkit', '@go-go-golems/ctk-mid': 'mid' };

const shared: Plugin = {
  name: 'ctk-shared',
  setup(b) {
    b.onResolve({ filter: /^@go-go-golems\/(compiler-toolkit|ctk-mid)$/ }, a => ({ path: a.path, namespace: 'ctk-shared' }));
    b.onLoad({ filter: /.*/, namespace: 'ctk-shared' }, a => ({
      contents: `module.exports = globalThis.__ctkShared[${JSON.stringify(SHARED[a.path])}];`,
      loader: 'js',
    }));
  },
};

export interface Bundle {
  code: string;
  bytes: number;
}

async function bundle(entry: string, plugins: Plugin[] = [], minify = true): Promise<Bundle> {
  const r = await build({
    define: entry === 'src/js/worker.ts' ? { CTK_RTQ_SOURCES: JSON.stringify(runtimeSources()) }
      : entry === 'src/js/page.ts' ? { CTK_JS_CONTROLS: JSON.stringify([sourceMode.control(), maxCallee.control(), eliminateLoads.control()]) }
      : {},
    entryPoints: [join(APP, entry)],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    conditions: ['ctk-source'],
    minify,
    write: false,
    legalComments: 'none',
    logLevel: 'warning',
    plugins,
  });
  const code = r.outputFiles![0].text;
  return { code, bytes: Buffer.byteLength(code) };
}

export const bundleWorker = (minify = true): Promise<Bundle> => bundle('src/worker.ts', [], minify);
export const bundleNative = (minify = true): Promise<Bundle> => bundle('src/native.ts', [shared], minify);
export const bundlePage = (minify = true): Promise<Bundle> => bundle('src/page.ts', [], minify);
export const bundleRunner = (minify = true): Promise<Bundle> => bundle('src/run-worker.ts', [], minify);
export const bundleJSPage = (minify = true): Promise<Bundle> => bundle('src/js/page.ts', [], minify);
export const bundleJSWorker = (minify = true): Promise<Bundle> => bundle('src/js/worker.ts', [], minify);
export const bundleTypedPage = (minify = true): Promise<Bundle> => bundle('src/typed/page.ts', [], minify);
export const bundleTypedWorker = (minify = true): Promise<Bundle> => bundle('src/typed/worker.ts', [], minify);
export const bundleLanguagesPage = (minify = true): Promise<Bundle> => bundle('src/languages/page.ts', [], minify);
export const bundleLanguagesWorker = (minify = true): Promise<Bundle> => bundle('src/languages/worker.ts', [], minify);
