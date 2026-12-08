// A minimal exception-handling module for the native engine, run through runScriptNative's command protocol.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHost } from '../src/native/build.ts';
import { runScriptNative } from '../src/spec/native.ts';
import { wasm, I } from './asm.ts';

const work = join(dirname(fileURLToPath(import.meta.url)), '../out/native-eh');
const host = buildHost(work);

test('native eh: catch across a call, catch_all_ref and rethrow', async () => {
  const dir = join(work, 'eh-min');
  mkdirSync(dir, { recursive: true });
  // tag $t (param i32); thrower: throw $t 42; catch: try_table catch $t → block, else fall-through 7
  // saver: catch_all_ref saves the exn in a local, rethrows it with throw_ref, catches the payload again
  const mod = wasm({
    types: [
      [['i32'], []], // 0: the tag
      [[], ['i32']], // 1
    ],
    tags: [0],
    funcs: [
      { type: 1, body: [I.i32(42), I.throw(0)], export: 'thrower' },
      {
        type: 1,
        body: [I.block('i32'), I.try_table('i32', [[0, 0, 0]]), I.call(0), I.end, I.end],
        export: 'catch',
      },
      {
        type: 1,
        locals: ['exnref'],
        body: [
          I.block('exnref'),
          I.try_table('i32', [[3, 0]]),
          I.call(0),
          I.end,
          I.drop,
          I.ref_null('exnref'),
          I.end,
          I.set(0),
          I.block('i32'),
          I.try_table('i32', [[0, 0, 0]]),
          I.get(0),
          I.throw_ref,
          I.i32(-1),
          I.end,
          I.end,
        ],
        export: 'rethrow',
      },
      { type: 1, body: [I.i32(5), I.throw(0)], export: 'uncaught' },
    ],
  });
  writeFileSync(join(dir, 'ehmin.wasm'), mod);
  const exn = (line: number, field: string, args: { type: string; value: string }[] = []) => ({
    type: 'assert_exception',
    line,
    action: { type: 'invoke' as const, field, args },
  });
  const ret = (line: number, field: string, value: number) => ({
    type: 'assert_return',
    line,
    action: { type: 'invoke' as const, field, args: [] },
    expected: [{ type: 'i32', value: String(value) }],
  });
  const commands = [
    { type: 'module', line: 1, filename: 'ehmin.wasm' },
    ret(2, 'catch', 42),
    ret(3, 'rethrow', 42),
    exn(4, 'uncaught'),
    exn(5, 'thrower'),
  ];
  writeFileSync(join(dir, 'ehmin.json'), JSON.stringify({ commands }));
  const r = await runScriptNative('ehmin', { suite: 'eh', dir, work: join(dir, 'plain'), libDir: work, host, verify: true });
  assert.deepEqual(r.failures, []);
  assert.equal(r.passed, 5);
});
