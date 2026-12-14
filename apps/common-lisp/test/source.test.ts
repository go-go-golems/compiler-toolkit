import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildHost, compileNative } from '@go-go-golems/ctk-run/native';
import test from 'node:test';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { instantiate } from '@go-go-golems/ctk-run';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compileSource } from '../src/index.ts';
import type { Atom } from '../src/index.ts';

const cases: [string, Atom[]][] = [
  ['(VaLuEs -1 \'a :ok nil t () 0)', [-1n, 'A', ':OK', 'NIL', 'T', 'NIL', 0n]],
  ['(values)', []],
  ['(values (values 4 5) (values) (values -9))', [4n, 'NIL', -9n]],
  ['(let ((x 9)) (multiple-value-bind (a b c) (values x (incf x)) (values a b c x)))', [9n, 10n, 'NIL', 10n]],
  ['(multiple-value-bind (x y z) (values) z)', ['NIL']],
  ['(multiple-value-bind (x y) (values 9 3 7) (values y x))', [3n, 9n]],
  ['(let ((x 7)) (let ((x 8) (y x)) (values x y)))', [8n, 7n]],
  ['(let ((x 7)) (let* ((x 8) (y x)) (values x y)))', [8n, 8n]],
  ['(let ((x 7)) (let ((x 8)) (setq x 1)) x)', [7n]],
  ['(let ((x 1)) (values (incf x) (setq x 9) (decf x 3) x))', [2n, 9n, 6n, 6n]],
  ['(defun twice (x) (incf x x)) (let ((x 6)) (values (twice x) x))', [12n, 6n]],
  ['(if 0 (values :yes :also) :no)', [':YES', ':ALSO']],
  ['(let ((x 0)) (values (and nil (incf x)) (or t (incf x)) x))', ['NIL', 'T', 0n]],
  ['(or (values nil 2) (values 3 4))', [3n, 4n]],
  ['(cond ((values nil 3) 1) ((values 0 2)) (t 9))', [0n]],
  ['(block x (catch \'x (return-from x (values 1 2))) 3)', [1n, 2n]],
  ['(catch :k (values 0 (throw :k (values 3 4)) 2))', [3n, 4n]],
  ['(catch :k (multiple-value-bind (a) (throw :k (values 4 5)) (1+ a)))', [4n, 5n]],
  ['(catch :k (unwind-protect (throw :k 2) (throw :k (values 3 4))))', [3n, 4n]],
  ['(prog1 (values 2 3) 9)', [2n]],
  ['(multiple-value-prog1 (values 2 3) 9)', [2n, 3n]],
  ['(defparameter *n* 1) (defun read-n () *n*) (values (let ((*n* 5)) (read-n)) *n*)', [5n, 1n]],
  ['(defparameter *n* 1) (progn (catch :k (let ((*n* 5)) (throw :k nil))) *n*)', [1n]],
  ['(values (+) (- 8 3 1) -4611686018427387904 4611686018427387903)', [0n, 4n, -(1n << 62n), (1n << 62n) - 1n]],
];
for (const [text, expected] of cases) {
  test(text, () => {
    const { program, decode } = compileSource(text);
    assert.deepEqual(decode(instantiate(program).invoke('run', [])).values, expected);
  });
}

const programs: [string, string, (n: bigint) => { values: Atom[]; specials: Record<string, bigint> }][] = [
  ['fresh strings, indexed mutation and lexical comparison', readFileSync(new URL('../examples/text.lisp', import.meta.url), 'utf8'),
    n => ({ values: [n + 2n, 90n, n, 'T', 'NIL'], specials: {} })],
  ['recursive cleanup', readFileSync(new URL('../examples/bindings.lisp', import.meta.url), 'utf8'),
    n => ({ values: [42n, 'NIL', 10n, 11n, n + 1n], specials: { '*CLEANUPS*': n + 1n } })],
  ['growing an empty heap and collecting multiple values',
    '(defun main (n) (let ((xs (multiple-value-list (values n 1 2)))) (values (car xs) (length xs))))',
    n => ({ values: [n, 3n], specials: {} })],
  ['allocated and quoted cells', readFileSync(new URL('../examples/pairs.lisp', import.meta.url), 'utf8'),
    n => ({ values: [n, 3n, 'T', 'T', 'NIL'], specials: {} })],
];
for (const [name, text, expected] of programs) test(name + ' on Mid, WebAssembly and native', () => {
  const { program, encode, decode } = compileSource(text);
  const instance = instantiate(program);
  const wasm = instantiateWeb(wasmBinary(program)).exports.run as (...args: bigint[]) => unknown[];
  const top = instance.stackPointer!.value;
  const depths = [0n, 1n, 8n];
  // ctk-run/instance transports i32 and f64. Use the underlying spec host's
  // batched protocol so the signed i64 result words never round through Number.
  const dir = mkdtempSync(join(tmpdir(), 'ctk-cl-'));
  const replies: string[] = [];
  try {
    const host = buildHost(dir);
    const so = join(dir, 'bindings.so');
    compileNative(program, so, dir);
    const commands = depths.map(n => 'invoke 0 x' + Buffer.from('run').toString('hex') + ' ' + encode(n)[0].toString(16));
    const input = ['instantiate 0 ' + so, ...commands, ''].join('\n');
    replies.push(...execFileSync(host, { input, encoding: 'utf8' }).trim().split('\n'));
    assert.equal(replies.shift(), 'ok');
    assert.equal(replies.length, depths.length);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  for (const n of depths) {
    const result = expected(n);
    assert.deepEqual(decode(instance.invoke('run', encode(n))), result);
    assert.deepEqual(decode(wasm(...encode(n))), result);
    const [ok, ...words] = replies.shift()!.split(' ');
    assert.equal(ok, 'ok');
    assert.deepEqual(decode(words.map(h => BigInt.asIntN(64, BigInt('0x' + h)))), result);
    assert.equal(instance.stackPointer!.value, top);
  }
});

test('source diagnostics locate malformed input and reject reader evaluation', () => {
  const parse = (text: string) => compileSource(text, { file: 'bad.lisp' });
  assert.throws(() => parse('; skipped\n (values'), /bad.lisp:2:2: missing/);
  assert.throws(() => parse('#.(print 1)'), /bad.lisp:1:1: unsupported token/);
  assert.throws(() => parse('(return-from missing)'), /no lexical block MISSING/);
  assert.throws(() => parse('4611686018427387904'), /signed 63-bit integer/);
});
