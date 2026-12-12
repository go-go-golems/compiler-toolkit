// bytecode.test.ts — the opcode table, the decoder and the depth walk on a dumped program (test/fixtures/guarded.js,
// dumped by qjs-main --dump: sum, and a for-of with try/catch/finally), without building QuickJS. It needs the
// extracted source tree (npm run qjs -- fetch; the gate's qjs-quickjs fetch) for quickjs-opcode.h.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP, checkWalks, codeOf, decode, fetchQuickJS, opcodeTable, parseDump, walk } from '../src/index.ts';

const ops = opcodeTable(fetchQuickJS({ offline: true }));
const fns = parseDump(readFileSync(join(APP, 'test', 'fixtures', 'guarded.dump'), 'utf8'));
const fn = (name: string) => fns.find(f => f.name === name)!;

test('the opcode table is the final bytecode numbering of quickjs-opcode.h', () => {
  const by = (n: string) => ops.find(o => o.name === n)!;
  assert.equal(by('invalid').code, 0);
  assert.deepEqual(by('push_i32'), { name: 'push_i32', code: 1, size: 5, nPop: 0, nPush: 1, fmt: 'i32' });
  // the short opcodes follow nop; the temporary `def` ones are not in the table
  assert.equal(by('push_minus1').code, by('nop').code + 1);
  assert.equal(ops.find(o => o.name === 'enter_scope'), undefined);
});

test("sum: the dump, the decoded instructions and the walk's depths (design-doc/01 §2.4.2)", () => {
  const f = fn('sum');
  assert.deepEqual([f.arg_count, f.var_count, f.stack_size, f.byte_code_len], [1, 2, 2, 41]);
  const code = codeOf(f);
  const insns = decode(code, ops);
  assert.deepEqual(
    insns.map(i => `${i.pc}:${i.op.name}`).slice(6, 10),
    ['10:get_loc_check', '13:get_arg0', '14:lt', '15:if_false8'],
  );
  assert.equal(insns.find(i => i.op.name === 'if_false8')!.target, 37);
  assert.equal(insns.find(i => i.op.name === 'goto8')!.target, 10);
  const w = walk(code, ops);
  assert.deepEqual(insns.map(i => w.depth[i.pc]), [0, 0, 1, 0, 0, 1, 0, 1, 2, 1, 0, 1, 2, 1, 0, 1, 2, 1, 0, 0, 1]);
  assert.deepEqual(w.leaders, [0, 10, 17, 37]);
  assert.equal(w.maxDepth, f.stack_size);
});

test('guarded: catch positions through for-of, try/catch and finally (gosub, ret, nip_catch-free unwinding)', () => {
  const f = fn('guarded');
  const w = walk(codeOf(f), ops);
  assert.equal(w.maxDepth, f.stack_size);
  // for_of_start at 9 encloses the loop; the catch at 13 its try block; the catch at 59 the catch block
  assert.equal(w.catchPos[12], 9);
  assert.equal(w.catchPos[18], 13);
  assert.equal(w.catchPos[64], 59);
  assert.equal(w.catchPos[103], -1);
  assert.deepEqual(w.leaders, [0, 12, 25, 38, 55, 58, 79, 82, 87, 88, 97, 101]);
});

test('every function of the fixture agrees with stack_size; an inconsistent depth is refused', () => {
  assert.deepEqual(checkWalks(fns, ops), []);
  // sum with its `goto8 10` retargeted to 13 (depth 1 there, 0 at the goto): the walk refuses it, as ss_check does
  const code = codeOf(fn('sum'));
  code[36] = 13 - 36;
  assert.throws(() => walk(code, ops), /inconsistent stack size at pc 13/);
});
