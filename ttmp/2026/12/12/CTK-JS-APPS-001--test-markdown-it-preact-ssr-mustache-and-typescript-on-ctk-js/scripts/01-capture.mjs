// Run from the repository root through batch. Reuse the ladder's Node driver and IIFE format.
import { buildSync } from 'esbuild';
import { capture, NODE_RELEASE } from '@go-go-golems/ctk-js';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const root = import.meta.dirname, work = join(root, 'work'), receipts = resolve(root, '../sources');
mkdirSync(work, { recursive: true });
const checks = {
  mustache: ['Ink &amp; Paper', 'Pen &lt;blue&gt; USD 4', 'Journal USD 12 sold', 'Empty cart'],
  preact: ['<section>', 'Pen &lt;blue>', '<strong>On sale</strong>', 'class="regular"', 'Journal'],
  markdown: ['<h1>Ink &amp; Paper</h1>', '<strong>Pen</strong>', 'href="/shop"', '<code>x &lt; y</code>'],
  typescript: ['export const total', 'items.reduce', 'void 0', '\n[]\n'],
};
function bundle(name, file) {
  if (name === 'preact-sync') {
    // Diagnostic only. Force the same scheduler choice on Node and CTK.
    const original = readFileSync(join(work, 'preact.js'));
    const oracle = JSON.parse(readFileSync(join(receipts, 'preact.node.json')));
    assert.equal(createHash('sha256').update(original).digest('hex'), oracle.sha256);
    const prefix = [
      'var Promise;',
      'var timerCalls = 0;',
      'function setTimeout() { ++timerCalls; throw new Error("unexpected timer"); }',
    ].join('\n');
    writeFileSync(file, prefix + '\n' + original + '\nconsole.log(typeof Promise, timerCalls);\n');
    return oracle.stdout + 'undefined 0\n';
  }
  assert(Object.hasOwn(checks, name));
  const result = buildSync({
    entryPoints: ['drivers/' + name + '.js'], absWorkingDir: root, outfile: file,
    bundle: true, format: 'iife', platform: 'node', metafile: true,
    // Select the in-memory compiler. Its optional Node sys adapter opens files.
    define: name === 'typescript' ? { process: 'undefined' } : { 'process.env.NODE_ENV': '"production"' },
  });
  const inputs = Object.keys(result.metafile.inputs);
  assert(inputs.some(x => x.startsWith('node_modules/')) && !inputs.some(x => x.startsWith('../')));
}

for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(checks)) {
  const file = join(work, name + '.js');
  const diagnostic = bundle(name, file);
  const c = capture(file, { timeout: 120000 }); // same as apps/js/ladder/ladder.ts
  assert.equal(c.status, 0, c.stderr);
  assert(!c.stdout.startsWith('uncaught '), c.stdout);
  if (diagnostic) assert.equal(c.stdout, diagnostic);
  else for (const part of checks[name]) assert(c.stdout.includes(part), c.stdout);
  const bytes = readFileSync(file);
  const reference = { node: NODE_RELEASE, bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'), stdout: c.stdout };
  const path = join(receipts, name + '.node.json');
  if (existsSync(path)) assert.deepEqual(reference, JSON.parse(readFileSync(path)));
  else writeFileSync(path, JSON.stringify(reference, null, 2) + '\n');
  writeFileSync(join(work, name + '.listing'), c.listing, 'latin1');
  console.log(name, bytes.length, c.stdout);
}
