// imports-throw.test.ts — `importsThrow: false` (translate.ts's TranslateOptions): a module whose imports cannot throw
// tests for a pending exception only where its own throws can reach, and the native runtime links only host functions
// to it (the descriptor's CTKW_F_NOTHROW_IMPORTS).

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { encode } from '@go-go-golems/ctk-backend/wasm';
import { WASM3, WasmException, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidIR, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import { decode } from '../src/binary.ts';
import { buildHost, compileToSo } from '@go-go-golems/ctk-run/native';
import { compile } from '../src/compile.ts';
import { hostFunc, instantiate } from '@go-go-golems/ctk-run';
import { translate } from '../src/translate.ts';
import { validate } from '../src/validate.ts';
import { I, wasm } from './asm.ts';
import type { ModuleDef } from './asm.ts';

/** what the translation tests after: the callees of direct calls marked `eh`, the number of marked call_indirects,
 *  and the number of `exn.pending` reads (a poll after each marked call, one more per handler's dispatch) */
function polled(ir: ModuleOf<MidIR>): { direct: string[]; indirect: number; pending: number } {
  const names = (ir.meta as ModuleMeta).fnNames;
  const out = { direct: [] as string[], indirect: 0, pending: 0 };
  for (const f of ir.fns as any[])
    for (const v of f.values() as any[]) {
      if (v.kind === 'call' && v.attrs.eh) out.direct.push(`${f.name}->${names[v.attrs.func]}`);
      else if (v.kind === 'call_indirect' && v.attrs.eh) out.indirect++;
      else if (v.kind === 'exn.pending') out.pending++;
    }
  out.direct.sort();
  return out;
}

const translated = (m: WasmModule, importsThrow?: boolean) => {
  validate(m, WASM3);
  const ir = translate(m, WASM3, { importsThrow });
  ir.apply(tk.std.verifySSA);
  ir.apply(verifyMid);
  return ir;
};

// a module that throws nothing: f1 (`inner`) calls the import f0, f2 (`run`) calls f1 and, through its table, f1 again.
// `more` adds imports after f0 (the functions after them are renumbered), types and functions.
const plain = (more: Partial<ModuleDef> = {}): ModuleDef => {
  const imports = [{ module: 'env', name: 'f', type: 0 }, ...(more.imports ?? [])];
  const inner = imports.length;
  return {
    ...more,
    types: more.types ?? [[[], ['i32']]],
    imports,
    table: [inner],
    funcs: [
      { type: 0, body: [I.call(0)], export: 'inner' },
      { type: 0, body: [I.call(inner), I.i32(0), I.call_indirect(0), I['i32.add']], export: 'run' },
      ...(more.funcs ?? []),
    ],
  };
};

test('a module that throws nothing is tested after its import-reaching and indirect calls unless its imports cannot throw', () => {
  const m = decode(wasm(plain()));
  // (no name section: the functions are f<index>)
  assert.deepEqual(polled(translated(m)), { direct: ['f1->f0', 'f2->f1'], indirect: 1, pending: 3 });
  const closed = translated(m, false);
  assert.deepEqual(polled(closed), { direct: [], indirect: 0, pending: 0 });
  assert.equal((closed.meta as ModuleMeta).importsThrow, false);
  assert.equal((translated(m).meta as ModuleMeta).importsThrow, undefined);
});

test('an indirect call is still tested when a function reference can enter the module from outside', () => {
  const variants: [string, Partial<ModuleDef>, ((m: WasmModule) => void)?][] = [
    ['an exported table', {}, m => void m.exports.push({ name: 't', kind: 'table', index: 0 })],
    // (a table import comes first in the table index space: the segment and the call_indirect use it)
    ['an imported table', {}, m => void m.imports.push({ module: 'env', name: 't', desc: { kind: 'table', table: { elem: 'funcref', limits: { min: 1 } } } })],
    ['an imported funcref global', { importGlobals: [{ module: 'env', name: 'g', type: 'funcref' }] }],
    ['an exported funcref global', { globals: [{ type: 'funcref', mutable: true, init: [0xd0, 0x70], export: 'g' }] }],
    ['an import returning a funcref', { types: [[[], ['i32']], [[], ['funcref']]], imports: [{ module: 'env', name: 'r', type: 1 }] }],
    ['an export taking a funcref', { types: [[[], ['i32']], [['funcref'], []]], funcs: [{ type: 1, body: [], export: 'take' }] }],
  ];
  for (const [what, more, change] of variants) {
    const m = decode(wasm(plain(more)));
    change?.(m);
    const p = polled(translated(decode(encode(m)), false));
    assert.equal(p.indirect, 1, what);
    assert.deepEqual(p.direct, [], what);
  }
});

// a module that throws: f1 (`throw7`) throws 7 and sits in the table, f2 (`log`) calls the import f0, f3 (`via`) calls f2
// and then f1 through the table, f4 (`catch`) catches what f3 lets out, f5 (`uncaught`) does not
const throwing = wasm({
  types: [[['i32'], []], [[], []], [[], ['i32']]],
  imports: [{ module: 'spectest', name: 'print_i32', type: 0 }],
  tags: [{ type: 0 }],
  table: [1],
  funcs: [
    { type: 1, body: [I.i32(7), [0x08, 0]], export: 'throw7' },
    { type: 1, body: [I.i32(1), I.call(0)], export: 'log' },
    { type: 1, body: [I.call(2), I.i32(0), I.call_indirect(1)], export: 'via' },
    { type: 2, body: [I.block('i32'), [0x1f, 0x40, 1, 0, 0, 0], I.call(3), I.end, I.i32(-1), I.end], export: 'catch' },
    { type: 1, body: [I.call(3)], export: 'uncaught' },
  ],
});

test('a module that throws keeps the tests its own throws need, and its exceptions still unwind through direct and indirect calls', () => {
  const m = decode(throwing);
  // a poll after each marked call, and f4's dispatch reads the pending exception once
  assert.deepEqual(polled(translated(m)), { direct: ['f2->f0', 'f3->f2', 'f4->f3', 'f5->f3'], indirect: 1, pending: 6 });
  // f2 reaches only the import, so neither its call nor the call of it is tested; the throw's paths still are
  assert.deepEqual(polled(translated(m, false)), { direct: ['f4->f3', 'f5->f3'], indirect: 1, pending: 4 });
  let logged = 0;
  const inst = instantiate(compile(throwing, WASM3, { importsThrow: false }), (mod, name) =>
    mod === 'spectest' && name === 'print_i32' ? { kind: 'func', value: hostFunc({ params: ['i32'], results: [] }, () => (logged++, [])) } : undefined);
  assert.deepEqual(inst.invoke('catch', []), [7]);
  assert.throws(() => inst.invoke('uncaught', []), e => e instanceof WasmException && e.payload[0] === 7);
  assert.equal(logged, 2);
});

test('natively, a module compiled for imports that cannot throw links only host functions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctkw-imports-throw-'));
  try {
    const host = buildHost(dir);
    const so = (name: string, bytes: Uint8Array, importsThrow?: boolean) => {
      const path = join(dir, `${name}.so`);
      compileToSo(compile(bytes, WASM3, { importsThrow }), path, dir);
      return path;
    };
    // its exceptions unwind as before; its import is the spec host's print_i32, a host function
    const thrower = so('throwing', throwing, false);
    // a module that calls the function `f` of module `M`, compiled code
    const M = so('M', wasm({ types: [[[], ['i32']]], funcs: [{ type: 0, body: [I.i32(42)], export: 'f' }] }));
    const user = wasm({ types: [[[], ['i32']]], imports: [{ module: 'M', name: 'f', type: 0 }], funcs: [{ type: 0, body: [I.call(0)], export: 'g' }] });
    const closed = so('closed', user, false);
    const open = so('open', user);
    const hex = (s: string) => Buffer.from(s).toString('hex');
    const out = execFileSync(host, {
      input: [
        `instantiate 0 ${thrower}`, `invoke 0 ${hex('catch')}`, `invoke 0 ${hex('uncaught')}`,
        `instantiate 1 ${M}`, `register 1 ${hex('M')}`,
        `instantiate 2 ${closed}`,
        `instantiate 3 ${open}`, `invoke 3 ${hex('g')}`, '',
      ].join('\n'),
      encoding: 'utf8',
    }).trim().split('\n');
    assert.deepEqual(out.slice(0, 5), ['ok', 'ok 7', 'exception', 'ok', 'ok']);
    assert.match(out[5]!, /^link import M\.f is a function of a compiled module, which can throw; this module was compiled for imports that cannot throw/);
    assert.deepEqual(out.slice(6), ['ok', 'ok 2a']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
