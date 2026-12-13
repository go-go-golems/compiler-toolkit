import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tk } from '@go-go-golems/compiler-toolkit';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { buildHost, compileNative, hostTarget } from '@go-go-golems/ctk-run/native';
import { lower } from './02-lower.mjs';

const fixture = fileURLToPath(new URL('01-transfer.lisp', import.meta.url));
const reference = execFileSync('sbcl', ['--script', fixture], { encoding: 'utf8' }).trim().split('\n');
for (const variant of ['plain', 'observer']) {
  console.log('Fixture', variant);
  compare(JSON.parse(reference.shift()), reference.splice(0, 15), variant);
}
assert.equal(reference.length, 0);

function compare(tree, resultLines, variant) {
  const cases = resultLines.map(line => {
    const [mode, base, ...results] = line.split(' ').map(Number);
    return { args: [mode, base], expected: [0, ...results] };
  });
  assert.equal(cases.length, 15);
  const program = lower(tree);
  console.log('Reference', execFileSync('sbcl', ['--version'], {encoding: 'utf8'}).trim());
  console.log('Read form', JSON.stringify(tree));
  console.log('Mid', program.ir.fns[0].blocks.length, 'blocks', program.ir.fns[0].values().length, 'values');
  if (!tk.checks()) program.ir.print();
  const midRows = p => cases.map(({args}) => p.ir.run('probe', args, {}));
  const expected = cases.map(row => row.expected);
  assert.deepEqual(midRows(program), expected);

  for (const fault of ['drop-second', 'ignore-new-exit', 'skip-unbind', 'catch-any']) {
    const rows = midRows(lower(tree, fault));
    const wrong = rows.filter((row, i) => row.some((v,j) => v !== expected[i][j])).length;
    console.log('Planted fault', fault, 'mismatches', wrong, '/', cases.length);
    if (fault === 'catch-any' && variant === 'plain') assert.equal(wrong, 0);
    else assert.ok(wrong > 0);
  }

  const bytes = wasmBinary(program);
  const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes));
  const wasmRows = cases.map(({args}) => wasm.exports.probe(...args));
  assert.deepEqual(wasmRows, expected);
  console.log('Wasm bytes', bytes.length);
  const dir = mkdtempSync(join(tmpdir(), 'ctk-cl-'));
  try {
    const host = buildHost(dir);
    const so = join(dir, 'probe.so');
    const compiled = compileNative(program, so, dir);
    const name = 'x' + Buffer.from('probe').toString('hex');
    const commands = cases.map(({args}) => 'invoke 0 ' + name + ' ' + args.map(x => x.toString(16)).join(' '));
    const output = execFileSync(host, [], { input: ['instantiate 0 ' + so, ...commands, ''].join('\n'), encoding: 'utf8' });
    const responses = output.trim().split('\n');
    assert.equal(responses.shift(), 'ok');
    const nativeRows = responses.map(line => {
      const [status, ...bits] = line.trim().split(' ');
      assert.equal(status, 'ok', line);
      return bits.map(hex => Number(BigInt.asIntN(32, BigInt('0x' + hex))));
    });
    assert.deepEqual(nativeRows, expected);
    console.log('Native target', hostTarget(), 'assembly lines', compiled.asm.trimEnd().split('\n').length);
    console.log('mode base | destination count v0 v1 observed restored');
    nativeRows.forEach((r,i) => console.log(cases[i].args.join(' '), '|', r.join(' ')));
  } finally {
    rmSync(dir, {recursive:true,force:true});
  }
  console.log('PASS SBCL, Mid, Wasm and native agree on', cases.length, 'cases. Checks', tk.checks());
}
