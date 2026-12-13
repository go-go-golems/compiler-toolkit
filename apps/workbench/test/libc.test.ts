// the C library in the browser (src/libc.ts over build/libc-pack.ts's pack) builds the programs node's library does:
// the examples run on V8 with the same output from either; the pack holds every file a member reads
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compileProgram } from '@go-go-golems/ctk-c';
import { hosted } from '@go-go-golems/ctk-c/libc';
import { jsImports, memFS, WasiExit, wasiHost } from '@go-go-golems/ctk-run/wasi';
import { buildLibcPack } from '../build/libc-pack.ts';
import { gatherExamples } from '../build/projects.ts';
import { ctkAdapter } from '../src/ctk.ts';

async function run(wasm: Uint8Array, args: string[]): Promise<{ code: number; out: string }> {
  let out = '';
  const dec = new TextDecoder();
  const host = wasiHost({ args, env: [], fs: memFS({}), write: (_fd, b) => void (out += dec.decode(b)) });
  const { instance } = await WebAssembly.instantiate(wasm as Uint8Array<ArrayBuffer>, { wasi_snapshot_preview1: jsImports(host) } as WebAssembly.Imports);
  host.bindBytes(() => new Uint8Array((instance.exports.memory as WebAssembly.Memory).buffer));
  try {
    (instance.exports._start as () => void)();
    return { code: 0, out };
  } catch (e) {
    if (e instanceof WasiExit) return { code: e.code, out };
    throw e;
  }
}

test('the packed library: its index and members are the node library\'s', () => {
  const pack = buildLibcPack();
  const lib = hosted().libc;
  assert.equal(pack.members.length, lib.index.length);
  assert.deepEqual(pack.index, lib.index);
  assert.deepEqual(pack.start, lib.start);
  for (const m of pack.members) assert.ok(pack.files[m.path] !== undefined, `${m.path} is packed`);
  for (const h of ['stdio.h', 'stdlib.h', 'string.h', 'math.h', 'stdint.h']) assert.ok(pack.system.concat(pack.freestanding).some(d => pack.files[`${d}/${h}`] !== undefined), `<${h}>`);
});

for (const ex of gatherExamples().filter(e => e.spec.compile.options.hosted !== false)) {
  test(`${ex.spec.id}: built with the browser's library, it runs as built with node's`, async () => {
    const a = ctkAdapter({ libc: buildLibcPack() });
    const sum = await a.compile(ex.files, ex.spec.compile, () => {});
    assert.ok(sum.ok, JSON.stringify(sum.diagnostics));
    const browser = (await a.output('wasm', () => {})).binary!;
    const node = wasmBinary(compileProgram(ex.spec.compile.sources.map(s => ({ path: `/${s}`, text: ex.files[s] })), { ...hosted(), defines: ex.spec.compile.defines }).program);
    const args = [ex.spec.id, ...ex.spec.run.args];
    const [x, y] = [await run(browser, args), await run(node, args)];
    assert.equal(x.code, 0);
    assert.deepEqual(x, y);
    assert.ok(x.out.length > 10);
  });
}
