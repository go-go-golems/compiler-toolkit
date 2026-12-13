// The test programs (test/programs/*.c): each compiled by ctk-c to mid (its SSA checked by tk.std.verifySSA) and run on
// mid's interpreter, its output and exit code compared with NAME.expected (clang's behaviour, written by CTK-008's
// scripts/02-expected-from-clang.ts). Then the same program as a Wasm binary (wasmBinary: the structurizer), which
// apps/wasm's validator accepts and Node's own WebAssembly engine runs, with the same output.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compile } from '../src/index.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { formatDouble, run } from '../src/run/test-host.ts';
import { decode, validate } from '@go-go-golems/ctk-wasm';
import { WASM2 } from '@go-go-golems/ctk-mid';

class Exit {
  declare code: number;
  constructor(code: number) {
    this.code = code;
  }
}

/** Node's WebAssembly (this package's type-checking lib has no WebAssembly namespace) */
const WA = (globalThis as unknown as { WebAssembly: { instantiate(b: Uint8Array, imports: object): Promise<{ instance: { exports: Record<string, unknown> } }> } }).WebAssembly;

/** a freestanding module on Node's WebAssembly, with test-host.ts's functions: its output and main's result */
async function runV8(bytes: Uint8Array): Promise<{ out: string; code: number }> {
  let out = '';
  let mem: { buffer: ArrayBuffer } | null = null;
  const u8 = () => new Uint8Array(mem!.buffer);
  const cstr = (p: number) => {
    const u = u8();
    let s = '';
    for (let i = p >>> 0; u[i]; i++) s += String.fromCharCode(u[i]);
    return s;
  };
  const env: Record<string, (...a: any[]) => unknown> = {
    putchar: (c: number) => ((out += String.fromCharCode(c & 0xff)), c),
    puts: (p: number) => ((out += cstr(p) + '\n'), 0),
    print_int: (v: number) => void (out += String(v)),
    print_uint: (v: number) => void (out += String(v >>> 0)),
    print_i64: (v: bigint) => void (out += String(v)),
    print_u64: (v: bigint) => void (out += String(BigInt.asUintN(64, v))),
    print_double: (v: number) => void (out += formatDouble(v)),
    print_str: (p: number) => void (out += cstr(p)),
    memset: (d: number, c: number, n: number) => (u8().fill(c & 0xff, d, d + n), d),
    memcpy: (d: number, s: number, n: number) => (u8().copyWithin(d, s, s + n), d),
    memmove: (d: number, s: number, n: number) => (u8().copyWithin(d, s, s + n), d),
    exit: (v: number) => {
      throw new Exit(v);
    },
    abort: () => {
      throw new Exit(134);
    },
  };
  const { instance } = await WA.instantiate(bytes, { env });
  mem = instance.exports.memory as { buffer: ArrayBuffer };
  const main = instance.exports.main as (...a: number[]) => number | undefined;
  let code = 0;
  try {
    code = Number(main(...new Array(main.length).fill(0)) ?? 0);
  } catch (x) {
    if (x instanceof Exit) code = x.code;
    else throw x;
  }
  return { out, code };
}

const dir = join(dirname(fileURLToPath(import.meta.url)), 'programs');
const programs = readdirSync(dir).filter(f => f.endsWith('.c')).sort();

for (const p of programs) {
  const file = join(dir, p);
  const expFile = file.replace(/\.c$/, '.expected');
  test(p, async () => {
    assert.ok(existsSync(expFile), `${p} has no .expected file`);
    const r = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]), check: true });
    const res = run(r.program);
    const show = (out: string, code: number) => `${out}${out.endsWith('\n') || !out ? '' : '\n'}[exit ${code}]\n`;
    const want = readFileSync(expFile, 'utf8');
    assert.equal(show(res.out, res.code), want);
    const bytes = wasmBinary(r.program);
    validate(decode(bytes, { features: WASM2 }), WASM2);
    const v8 = await runV8(bytes);
    assert.equal(show(v8.out, v8.code), want, 'the Wasm binary on V8');
  });
}
