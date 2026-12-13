import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { streamX64 } from '@go-go-golems/ctk-backend';
import { linkArgs } from '@go-go-golems/ctk-wasm/native';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
import { compileTree, parseProgram } from '../src/front/generate.ts';
import { outlineInitializers } from '../src/front/outline.ts';
import { translate } from '../src/translate.ts';
import { Image } from '../src/image.ts';
import { runtimeImage } from '../src/runtime-image.ts';
import { speculateWhole } from '../src/whole/plan.ts';
import { streamProgram } from '../src/whole/stream.ts';

test('streaming x64 resolves forward calls, exception handlers and late image data', { skip: process.arch !== 'x64' }, () => {
  const src = `
    function read(o) {
      const held = { n: 40 };
      try { return held.n + later(o); } catch (e) { return held.n + " caught"; }
    }
    function later(o) {
      return [o][0].n;
    }
    let calls = 0;
    function table() { return [[1, 2], [3.5, , 4], [null, true, "text"], [7, { n: 4 }], ++calls]; }
    const a = table(), b = table();
    a[0][0] = 7;
    a[3][1].n = 9;
    console.log(b[3][1].n, a[4], b[4]);
    console.log(read({ n: 2 }), read(null), b[0][0], b[1][0], 1 in b[1], b[2].join("/"));
  `;
  compare(src, true);
});

test('outlined initializers preserve hoisting, mutable bindings and data property order', { skip: process.arch !== 'x64' }, () => {
  // One more declaration and one more property than the control programs.
  const functions = Array.from({ length: 157 }, (_, i) => 'function f' + i + '(){return value+' + i + '}');
  const fields = Array.from({ length: 78 }, (_, i) => 'p' + i + ': f' + i + '()');
  compare(`
    function initialize(value) {
      "use strict";
      var before = f156();
      ${functions.join('\n')}
      var data = { ${fields.join(',')} };
      var observe = () => f156();
      f156 = () => data.p77;
      return [before, observe(), Object.keys(data).length, f0.name];
    }
    console.log(initialize(2).join("/"));
  `, false);
});

function compare(src: string, stress: boolean) {
  const { program, refused } = compileTree(outlineInitializers(parseProgram(src)));
  assert.deepEqual(refused, []);
  if (!stress) {
    assert.ok([...program.functions.keys()].some(key => key.startsWith('initialize@')));
    assert.ok([...program.functions.keys()].some(key => key.startsWith('properties@')));
  }
  const dir = mkdtempSync(join(tmpdir(), 'ctk-stream-'));
  try {
    const asm = join(dir, 'program.s'), so = join(dir, 'program.so');
    const host = buildWasiHost(dir);
    if (stress) {
      const { tjs } = speculateWhole(translate(program).module, { types: false, ics: false });
      assert.ok((tjs.fn('table').values() as AnyValue[]).some(v => v.kind === 'array_recipe'));
    }
    streamProgram(program, (m, ir) => streamX64(m, ir, text => writeFileSync(asm, text + '\n', { flag: 'a' })),
      (name, why) => assert.fail(name + ' ' + why), stress ? { interval: 1, verify: true } : undefined);
    execFileSync('cc', linkArgs(asm, so, dir));
    const output = execFileSync(host, [so, 'test'], { encoding: 'utf8' });
    assert.equal(output, execFileSync(process.execPath, ['-e', src], { encoding: 'utf8' }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('image providers resolve lazily within one image and keep writable storage private', () => {
  let calls = 0;
  const providers = new Map([['scratch', (image: Image) => {
    calls++;
    return image.byteArray(new Uint8Array([calls]));
  }]]);
  const left = new Image(providers);
  const right = new Image(providers);
  assert.equal(calls, 0);
  const first = left.object('scratch');
  assert.equal(left.object('scratch'), first);
  assert.equal(calls, 1);
  right.object('scratch');
  assert.equal(calls, 2);
  const runtime = runtimeImage();
  for (const name of ['DecimalScratch', 'MathRandomState', 'AbortScratch']) {
    assert.equal(runtime.object(name), runtime.object(name));
    assert.ok(runtime.has(name));
  }
  assert.equal(right.has('DecimalScratch'), false);
});
