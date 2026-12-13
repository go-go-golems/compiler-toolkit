// The native compiler's bundle (tools/native-compiler) has no module loader and no files: it must hold everything it
// reads. Building it natively takes 12 GiB, so this runs the same bundle under node and compiles a small program.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInThisContext } from 'node:vm';

const dir = join(import.meta.dirname, '../tools/native-compiler');

test('the bundled compiler carries the runtime and compiles a program to x86-64 assembly', async () => {
  const { bundle } = (await import(join(dir, 'bundle.mjs'))) as { bundle(entry: string): Promise<string> };
  const source = await bundle(readFileSync(join(dir, 'entry.js'), 'utf8'));
  const asm: string[] = [];
  const messages: string[] = [];
  const run = runInThisContext(`(function (readStdin, console) {${source}\n})`) as (readStdin: () => string, console: object) => void;
  run(() => 'function add(a, b) { return a + b } console.log(add(20, 22))', {
    log: (text: string) => asm.push(text),
    error: (...parts: unknown[]) => messages.push(parts.join(' ')),
  });
  assert.equal(asm.at(-1), '# ctk-js complete', messages.join('\n'));
  assert.ok(asm.join('\n').includes('.intel_syntax noprefix'));
});
