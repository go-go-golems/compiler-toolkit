// native.ts — compiled functions as native code of this machine: mid through ctk-backend to assembler text, the system C
// compiler to a shared object (apps/wasm's native/build.ts), loaded and called by apps/wasm's spec host over its line
// protocol (`instantiate <id> <path>`, `invoke <id> <hex name> <hex bits>…`). Needs a C compiler; x86-64 or AArch64.

import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildHost, buildRuntime, compileToSo, hostTarget } from '@go-go-golems/ctk-wasm/native';
import type { Lowered } from './lower.ts';

export interface NativeModule {
  /** call a compiled function with int32 arguments; a trap is thrown as an Error with the trap's message */
  call(name: string, args: number[]): number;
}

/** Build the lowered module as a shared object in `dir` (the runtime and the host are built there once). */
export function nativeModule(low: Lowered, dir: string = join(tmpdir(), 'ctk-js-native')): NativeModule {
  mkdirSync(dir, { recursive: true });
  buildRuntime(dir);
  const host = buildHost(dir);
  const so = join(dir, `program-${process.pid}-${low.names.join('-')}.so`);
  compileToSo({ module: low.shell, ir: low.ir.clone() }, so, dir, { target: hostTarget() });
  const hex = (n: number) => BigInt.asUintN(64, BigInt(n)).toString(16);
  return {
    call(name, args) {
      const input = `instantiate 0 ${so}\ninvoke 0 x${Buffer.from(name).toString('hex')} ${args.map(hex).join(' ')}\n`;
      const [loaded, answer = ''] = spawnSync(host, [], { input, encoding: 'utf8' }).stdout.trim().split('\n');
      if (loaded !== 'ok') throw new Error(`the host did not load the module: ${loaded}`);
      const ok = /^ok ([0-9a-f]+)$/.exec(answer);
      if (!ok) throw new Error(answer.replace(/^trap \d+ /, ''));
      return Number(BigInt.asIntN(32, BigInt(`0x${ok[1]}`)));
    },
  };
}
