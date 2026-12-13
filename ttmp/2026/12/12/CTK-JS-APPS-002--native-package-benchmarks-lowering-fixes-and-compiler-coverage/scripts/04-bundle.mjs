import { buildSync } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const [name, packages, output] = process.argv.slice(2);
const driver = { mustache: '01-mustache.js', 'preact-ssr': '02-preact-ssr.js' }[name];
const inputs = [driver, '03-catalog.js'].map(file => readFileSync(join(import.meta.dirname, file), 'utf8'));
const r = buildSync({
  stdin: { contents: inputs.join('\n'), resolveDir: resolve(packages) },
  absWorkingDir: resolve(packages), bundle: true, write: false, metafile: true,
  platform: 'node', format: 'iife', define: { 'process.env.NODE_ENV': '"production"' },
});
assert(Object.keys(r.metafile.inputs).every(k => k === '<stdin>' || k.startsWith('node_modules/')));
writeFileSync(output, r.outputFiles[0].text, { flag: 'wx' });
