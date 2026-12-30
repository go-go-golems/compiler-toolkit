// The step limit (mid's instrument/limit.ts) end to end: a C program compiled with it gives the same results within the
// limit, traps in an endless loop and in endless recursion, and the counter tells a used-up limit from another trap.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compile } from '../src/index.ts';

const { WebAssembly } = globalThis as unknown as { WebAssembly: any };

const SOURCE = `
#define EXPORT(name) __attribute__((export_name(#name)))
EXPORT(sum) int sum(int n) { int s = 0; for (int i = 1; i <= n; i++) s += i; return s; }
EXPORT(spin) void spin(volatile int *p) { while (*p == 0) {} }
EXPORT(down) int down(int n) { return n == 0 ? 0 : 1 + down(n + 1); }
EXPORT(bad) int bad(int a, int b) { return a / b; }
extern unsigned char __heap_base;
EXPORT(fill) int fill(void) {
  int n = 0;
  for (unsigned char *p = &__heap_base; p < (unsigned char *)(__builtin_wasm_memory_size(0) * 65536); p += 64) { *(int *)p = -1; n++; }
  return n;
}
`;

function build(optimize: boolean) {
  const { program } = compile(SOURCE, 'limit.c', { stepLimit: true, optimize, check: true });
  const x = new WebAssembly.Instance(new WebAssembly.Module(wasmBinary(program))).exports as Record<string, any>;
  const { address } = program.stepLimit!;
  const counter = () => new DataView(x['memory'].buffer as ArrayBuffer);
  const call = (steps: bigint, name: string, ...args: number[]) => {
    counter().setBigInt64(address, steps, true);
    try {
      return { value: x[name](...args) as number, left: counter().getBigInt64(address, true) };
    } catch (e) {
      assert(e instanceof WebAssembly.RuntimeError);
      return { value: null, left: counter().getBigInt64(address, true) };
    }
  };
  return call;
}

for (const optimize of [true, false])
  test(`a step limit, ${optimize ? 'optimized' : '-O0'}`, () => {
    const call = build(optimize);
    const ok = call(100_000n, 'sum', 1000);
    assert.equal(ok.value, 500500);
    assert(ok.left > 0n && ok.left < 100_000n);
    assert.deepEqual(call(3n, 'sum', 1000), { value: null, left: 0n });
    assert.deepEqual(call(1_000_000n, 'spin', 0x8000), { value: null, left: 0n });
    assert.deepEqual(call(1000n, 'down', 1), { value: null, left: 0n });
    const fill = call(1_000_000n, 'fill'); // an allocator may take everything from __heap_base to the end of the memory
    assert(fill.value! > 0 && fill.left > 0n && fill.left < 1_000_000n);
    const trap = call(1000n, 'bad', 1, 0);
    assert.equal(trap.value, null);
    assert(trap.left > 0n);
  });
