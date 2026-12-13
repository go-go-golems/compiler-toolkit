// build/serve.ts — serve the built page for trying it hosted (and for the smoke test): dist/ and, beside the page,
// freedoom1.wad from the third-party cache (never from the repository). 127.0.0.1 only; nothing else is served.
//
//   node --conditions=ctk-source build/serve.ts [--port 8026]      then open http://127.0.0.1:8026/workbench.html

import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freedoomWad } from './projects.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

export function serve(port = 0, dist = join(APP, 'dist')): Promise<{ server: Server; url: string }> {
  const files: Record<string, { type: string; path: () => string }> = {
    '/workbench-js.html': { type: 'text/html; charset=utf-8', path: () => join(dist, 'workbench-js.html') },
    '/workbench.html': { type: 'text/html; charset=utf-8', path: () => join(dist, 'workbench.html') },
    '/workbench-full.html': { type: 'text/html; charset=utf-8', path: () => join(dist, 'workbench-full.html') },
    '/freedoom1.wad': { type: 'application/octet-stream', path: freedoomWad },
  };
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const f = req.method === 'GET' ? files[path === '/' ? '/workbench.html' : path] : undefined;
    const p = f?.path();
    if (!f || !p || !existsSync(p)) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('not found\n');
      return;
    }
    res.writeHead(200, { 'content-type': f.type, 'cache-control': 'no-store' }).end(readFileSync(p));
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` })));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const port = argv.includes('--port') ? Number(argv[argv.indexOf('--port') + 1]) : 8026;
  const { url } = await serve(port);
  process.stderr.write(`workbench: ${url}/workbench.html\n`);
}
