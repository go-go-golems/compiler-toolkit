// This script consumes a trusted in-repository fixture. It is not a Lisp reader or a sandbox.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compile } from '@go-go-golems/ctk-common-lisp';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { buildHost, compileNative, hostTarget } from '@go-go-golems/ctk-run/native';
import { transfer, modes, bases } from '../../../../../../apps/common-lisp/test/transfer.ts';

const inputs = bases.flatMap(base => modes.map(mode => [mode, base]));
const names = Object.keys(transfer.specials);

// Serialize one input in two directions. Each result row starts with count, then the
// actual values (without padding), then the dynamic observations in declaration order.
function lisp(x) {
  if (!Array.isArray(x)) return String(x);
  if (x[0] === 'call') return lisp(x.slice(1));
  if (x[0] === 'let') return '(let (' + lisp(x[1]) + ') ' + lisp(x[2]) + ')';
  return '(' + x.map(lisp).join(' ') + ')';
}
const source = [
  '(defpackage #:ctk-cl-abi (:use #:cl))', '(in-package #:ctk-cl-abi)',
  ...names.map(n => '(defparameter ' + n + ' ' + transfer.specials[n] + ')'),
  ...[...transfer.functions].reverse().map(({name, params, body}) => '(defun ' + name + ' ' + lisp(params) + ' ' + lisp(body) + ')'),
  ...inputs.map(args => '(let (' + names.map(n => '(' + n + ' ' + transfer.specials[n] + ')').join(' ') + ') ' +
    '(let ((r (multiple-value-list ' + lisp([transfer.entry, ...args]) + '))) ' +
    '(format t "~{~d~^ ~}~%" (append (list (length r)) r (list ' + names.join(' ') + ')))))'),
].join('\n');
console.log('SBCL source\n' + source.split('\n').slice(0, 2 + names.length + transfer.functions.length).join('\n'));
console.log(execFileSync('sbcl', ['--version'], {encoding: 'utf8'}).trim());
function runOracle() {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-cl-oracle-'));
  try {
    const path = join(dir, 'transfer.lisp');
    writeFileSync(path, source);
    return execFileSync('sbcl', ['--script', path], {encoding: 'utf8'}).trim().split('\n');
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}
const replies = runOracle();
assert.equal(replies.length, inputs.length);
const reference = replies.map(line => line.split(' ').map(BigInt));

const { program, decode } = compile(transfer);
const mid = instantiate(program);
const bytes = wasmBinary(program);
const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes));
const calls = program.ir.fns.flatMap(f => f.values().filter(v => v.kind === 'call'));
const copies = program.ir.fns.flatMap(f => f.values().filter(v => v.kind === 'memory.copy'));
console.log('Mid functions', program.ir.fns.length, 'call sites', calls.length, 'replacement copies', copies.length);
console.log('Wasm bytes', bytes.length);
const result = raw => {
  const {values, specials} = decode(raw);
  return [BigInt(values.length), ...values, ...names.map(n => specials[n])];
};
assert.deepEqual(inputs.map(args => result(mid.invoke('run', args))), reference);
assert.deepEqual(inputs.map(args => result(wasm.exports.run(...args))), reference);

const dir = mkdtempSync(join(tmpdir(), 'ctk-common-lisp-'));
try {
  const host = buildHost(dir), so = join(dir, 'transfer.so');
  const native = compileNative(program, so, dir);
  const commands = inputs.map(args => 'invoke 0 x' + Buffer.from('run').toString('hex') + ' ' +
    args.map(n => BigInt.asUintN(64, n).toString(16)).join(' '));
  const output = execFileSync(host, [], {input: ['instantiate 0 ' + so, ...commands, ''].join('\n'), encoding: 'utf8'});
  const lines = output.trim().split('\n');
  assert.equal(lines.shift(), 'ok');
  const rows = lines.map(line => {
    const [status, ...bits] = line.split(' ');
    assert.equal(status, 'ok', line);
    return result(bits.map(h => BigInt.asIntN(64, BigInt('0x' + h))));
  });
  assert.deepEqual(rows, reference);
  console.log('Native', hostTarget(), 'assembly lines', native.asm.trimEnd().split('\n').length);
  console.log('mode base | count values... | ' + names.join(' '));
  rows.forEach((row, i) => console.log(inputs[i].join(' '), '|', row.slice(0, -names.length).join(' '), '|', row.slice(-names.length).join(' ')));
} finally {
  rmSync(dir, {recursive: true, force: true});
}
console.log('PASS SBCL, Mid, Wasm, native agree on', inputs.length, 'cases');
