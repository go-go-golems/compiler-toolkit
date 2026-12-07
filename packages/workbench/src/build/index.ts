// build/index.ts — `@go-go-golems/ctk-workbench/build`, node: the single-file page. Everything the page needs is inside
// one HTML file: its scripts inline (each allowed by its hash in the Content-Security-Policy, nothing else may run),
// its styles inline, and its data (the worker's code, sources, the C library, …) as gzip+base64 blobs in
// <script type="application/octet-stream"> elements, which the browser never runs and the page unpacks on demand
// (blob.ts). The policy forbids all network access but the page's own origin (connect-src 'self': a hosted page may
// fetch a file beside it, such as Doom's WAD; from file:// nothing can be fetched at all).

import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

/** bytes or text, gzipped and base64-encoded (blob.ts's unpack undoes it) */
export function packBlob(data: Uint8Array | string): string {
  const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return gzipSync(bytes, { level: 9 }).toString('base64');
}

export interface PageParts {
  title: string;
  css: string;
  /** the body's HTML (before the data and the scripts) */
  body: string;
  /** blobs by id (packBlob's output): <script type="application/octet-stream" id="blob-<id>"> */
  blobs: Record<string, string>;
  /** inline scripts, run in order after the body */
  scripts: string[];
  /** connect-src: 'self' (default) or 'none' */
  connect?: "'self'" | "'none'";
}

const sha256 = (s: string): string => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

/** an inline script's text, safe inside <script> (a `</script` in a string or a comment would end it) */
export function scriptText(code: string): string {
  return code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
}

/** the policy: the inline scripts by hash; Wasm compiled by the page; workers and their imports from blob: URLs */
export function contentSecurityPolicy(scripts: string[], connect: string = "'self'"): string {
  return [
    "default-src 'none'",
    `script-src ${scripts.map(sha256).join(' ')} 'wasm-unsafe-eval' blob:`,
    'worker-src blob:',
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    `connect-src ${connect}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

export function singleHtml(p: PageParts): string {
  const scripts = p.scripts.map(scriptText);
  for (const [id, b64] of Object.entries(p.blobs)) if (!/^[A-Za-z0-9+/=]*$/.test(b64)) throw new Error(`blob ${id} is not base64`);
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(scripts, p.connect)}">`,
    `<title>${p.title.replace(/</g, '&lt;')}</title>`,
    '<link rel="icon" href="data:,">',
    `<style>${p.css.replace(/<\/style/gi, '<\\/style')}</style>`,
    '</head>',
    '<body>',
    p.body,
    ...Object.entries(p.blobs).map(([id, b64]) => `<script type="application/octet-stream" id="blob-${id}">${b64}</script>`),
    ...scripts.map(s => `<script>${s}</script>`),
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
