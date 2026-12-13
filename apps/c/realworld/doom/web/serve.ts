// serve.ts — the browser host's server (CTK-019 D3): a static file server in node, no packages, on 127.0.0.1 only.
//
//   node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/web/serve.ts [--port 8019] [--no-build]
//
//   /                the page (index.html) and its script (doom.js)
//   /wasi-host.js    @go-go-golems/ctk-run/wasi (packages/run/src/run/wasi-host.ts), the interpreter's WASI host, with its types stripped
//                    (module.stripTypeScriptTypes): the page runs the same host as the interpreter, V8 and rv32emu
//   /doom.wasm       the playable Doom (build.ts), built at start unless --no-build
//   /freedoom1.wad   the WADs, from the harness's extraction in $CTK_THIRD_PARTY (never from the repository)
//   /freedoom2.wad
// Nothing else is served. Open http://127.0.0.1:8019/ (?iwad=freedoom2.wad, &warp=1+1, &skill=3, &timedemo=demo1).

import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject } from '../../manifest.ts';
import { buildDoom, DEFAULT_OUT } from '../build.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const port = argv.includes('--port') ? Number(argv[argv.indexOf('--port') + 1]) : 8019;
const wasm = join(DEFAULT_OUT, 'doom.wasm');
if (!argv.includes('--no-build') || !existsSync(wasm)) await buildDoom(DEFAULT_OUT, ['wasm']);
const wads = join(loadProject('doom').extract, '1', 'freedoom-0.13.0');

const files: Record<string, { type: string; body: () => Buffer | string }> = {
  '/': { type: 'text/html; charset=utf-8', body: () => readFileSync(join(here, 'index.html')) },
  '/index.html': { type: 'text/html; charset=utf-8', body: () => readFileSync(join(here, 'index.html')) },
  '/doom.js': { type: 'text/javascript; charset=utf-8', body: () => readFileSync(join(here, 'doom.js')) },
  '/wasi-host.js': {
    type: 'text/javascript; charset=utf-8',
    body: () => stripTypeScriptTypes(readFileSync(fileURLToPath(import.meta.resolve('@go-go-golems/ctk-run/wasi')), 'utf8')),
  },
  '/doom.wasm': { type: 'application/wasm', body: () => readFileSync(wasm) },
  '/freedoom1.wad': { type: 'application/octet-stream', body: () => readFileSync(join(wads, 'freedoom1.wad')) },
  '/freedoom2.wad': { type: 'application/octet-stream', body: () => readFileSync(join(wads, 'freedoom2.wad')) },
};

createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  const f = req.method === 'GET' ? files[path] : undefined;
  if (!f) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('not found\n');
    return;
  }
  try {
    const body = f.body();
    res.writeHead(200, { 'content-type': f.type, 'cache-control': 'no-store' }).end(body);
  } catch (e) {
    res.writeHead(500, { 'content-type': 'text/plain' }).end(`${(e as Error).message}\n`);
  }
}).listen(port, '127.0.0.1', () => process.stderr.write(`doom: http://127.0.0.1:${port}/\n`));
