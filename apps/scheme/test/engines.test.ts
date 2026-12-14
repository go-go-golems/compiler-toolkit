import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildHost, compileNative } from '@go-go-golems/ctk-run/native';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { compile, decode } from '../src/index.ts';

test('the generated branch and its fresh labels agree on Mid, Wasm and native on re-entry', () => {
  const file = new URL('../examples/13-compiler.scm', import.meta.url);
  const app = compile(readFileSync(file, 'utf8'), file.pathname);
  assert.equal(app.run(), true);
  const web = instantiateWeb(app.wasm());
  const main = web.exports.main as () => bigint;
  assert.equal(decode(main()), true);
  assert.equal(decode(main()), true);

  // Scheme exports a tagged i64. The native spec host returns its raw bits.
  const dir = mkdtempSync(join(tmpdir(), 'ctk-scheme-'));
  try {
    const host = buildHost(dir), so = join(dir, 'compiler.so');
    compileNative(app.program, so, dir);
    const call = 'invoke 0 x' + Buffer.from('main').toString('hex') + '\n';
    const input = 'instantiate 0 ' + so + '\n' + call + call;
    const lines = execFileSync(host, [], { input, encoding: 'utf8' }).trim().split('\n');
    assert.equal(lines.shift(), 'ok');
    assert.equal(lines.length, 2);
    for (const line of lines) {
      assert.match(line, /^ok [0-9a-f]+$/);
      assert.equal(decode(BigInt.asIntN(64, BigInt('0x' + line.slice(3)))), true);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
