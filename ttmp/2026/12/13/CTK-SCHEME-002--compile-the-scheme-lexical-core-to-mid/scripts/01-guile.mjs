// Differential validation executes ONLY the trusted example files listed below.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile, decode } from '@go-go-golems/ctk-scheme';
import { buildHost, compileNative } from '@go-go-golems/ctk-run/native';

const cases = ['01-mutual', '02-shadow', '03-hygiene', '04-shared', '05-higher-order', '06-growth', '07-branch'];
const run = (cmd, args, input) => execFileSync(cmd, args, { input, encoding: 'utf8' }).trim();
const show = result => typeof result === 'boolean' ? (result ? '#t' : '#f') : String(result);
console.log({ node: process.version, cpu: process.arch, guile: run('guile', ['--version']).split('\n')[0] });
const dir = mkdtempSync(join(tmpdir(), 'ctk-scheme-'));
try {
  const host = buildHost(dir);
  for (const name of cases) {
    const file = 'apps/scheme/examples/' + name + '.scm';
    const guile = run('guile', ['--no-auto-compile', '--r7rs', '-c',
      '(write (primitive-load "' + file + '")) (newline)']);
    const result = compile(readFileSync(file, 'utf8'), file);
    const mid = show(result.run());
    const bytes = result.wasm();
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes));
    const wasm = show(decode(instance.exports.main()));
    const so = join(dir, name + '.so');
    const { asm } = compileNative(result.program, so, dir);
    const response = run(host, [], 'instantiate 0 ' + so + '\ninvoke 0 x6d61696e\n');
    assert.match(response, /^ok\nok [0-9a-f]+$/);
    const native = show(decode(BigInt.asIntN(64, BigInt('0x' + response.split(' ').pop()))));
    const values = result.program.ir.size;
    console.log(JSON.stringify({ name, guile, mid, wasm, native, values, wasmBytes: bytes.length, asmTextBytes: Buffer.byteLength(asm) }));
    assert.deepEqual([mid, wasm, native], [guile, guile, guile], name);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
