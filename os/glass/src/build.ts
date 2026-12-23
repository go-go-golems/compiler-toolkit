import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { pack } from '@go-go-golems/ctk-courier/replay';
import { capture } from './record.ts';

const args = process.argv.slice(2);
if (args.length && args.length !== 2) throw Error('Usage: npm run build -w os/glass -- [home.sqlite new.html]');
const [journal, target = 'dist/glass.html'] = args;
const recordings = await capture(journal);
if (!recordings.length) throw Error('This journal contains no processes');
const js = await build({
  entryPoints: [fileURLToPath(new URL('app.tsx', import.meta.url))],
  platform: 'browser', conditions: ['ctk-source'], target: 'es2022', bundle: true,
  format: 'iife', jsx: 'automatic', minify: true, write: false,
});
const css = readFileSync(new URL('style.css', import.meta.url), 'utf8');
// Journal strings include guest-controlled output. They must stay inside the data element.
const data = pack(recordings).replaceAll('<', '\\u003c');
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'wasm-unsafe-eval'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Glass · Courier debugger</title><style>${css}</style></head>
<body><div id="app"></div><script id="recordings" type="application/json">${data}</script>
<script>${js.outputFiles[0].text}</script></body></html>`;
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, html, { flag: journal ? 'wx' : 'w', mode: 0o600 });
console.log(`${resolve(target)} · ${recordings.length} processes · ${Buffer.byteLength(html)} bytes`);
