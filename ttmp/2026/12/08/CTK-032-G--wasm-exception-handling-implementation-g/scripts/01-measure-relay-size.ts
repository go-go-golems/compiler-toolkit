// Compare generated code for the same unprotected bridging function under the two feature presets.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encode } from '@go-go-golems/ctk-backend/wasm';
import { WASM2, WASM_EH } from '@go-go-golems/ctk-mid';
import { compileWasm } from '@go-go-golems/ctk-wasm';

const type = { params: ['i32'] as ['i32'], results: ['i32'] as ['i32'] };
const wasm = encode({
  types: [type],
  imports: [{ module: 'outside', name: 'callee', desc: { kind: 'func', type: 0 } }],
  funcs: [0],
  tables: [],
  mems: [],
  globals: [],
  exports: [{ name: 'relay', kind: 'func', index: 1 }],
  start: null,
  elems: [],
  dataCount: null,
  codes: [{ type: 0, locals: [], body: [{ op: 'local.get', x: 0 }, { op: 'call', x: 0 }] }],
  datas: [],
  names: new Map(),
  customs: [],
});
const tmp = mkdtempSync(join(tmpdir(), 'ctk032g-size-'));
try {
  for (const target of ['x64', 'a64'] as const) {
    for (const [name, features] of [['wasm2', WASM2], ['wasm-eh', WASM_EH]] as const) {
      const source = join(tmp, 'relay.s');
      const object = join(tmp, 'relay.o');
      writeFileSync(source, compileWasm(wasm, { target, features }).asm);
      const triple = target === 'x64' ? 'x86_64-linux-gnu' : 'aarch64-linux-gnu';
      execFileSync('clang', [`--target=${triple}`, '-c', source, '-o', object]);
      const sizes = execFileSync('size', ['-A', object], { encoding: 'utf8' });
      const bytes = /^\.text\s+(\d+)/m.exec(sizes)?.[1];
      if (!bytes) throw new Error(`cannot find .text section in ${sizes}`);
      console.log(`${target} ${name} ${bytes} bytes .text`);
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
