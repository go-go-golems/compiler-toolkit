// midfile.ts — a lowered program in a file (packages/mid's text format, `ctk-mid/1`), so that one process compiles a
// program and others run it: the real-world and corpus harnesses compile in the parent and run the interpreter and the
// RV32 emulator in child processes, as they once ran a Wasm binary. The file holds the module description and the
// functions; it is read back with the features ctk-c lowers for (WASM2). A Wasm binary reads as a program too (decoded
// and translated to mid): the real-world ladder's reference builds and its round trip (ctk-c's program emitted as Wasm).

import { readFileSync, writeFileSync } from 'node:fs';
import { WASM2, readMid, writeMid } from '@go-go-golems/ctk-mid';
import { decode, translate, validate } from '@go-go-golems/ctk-wasm';
import type { MidProgram } from '@go-go-golems/ctk-wasm';

/** write a program to `path` */
export function writeProgram(path: string, p: MidProgram): void {
  writeFileSync(path, writeMid(p.module, p.ir));
}

/** read a program written by writeProgram, or a Wasm binary (a path ending in .wasm) */
export function readProgram(path: string): MidProgram {
  if (path.endsWith('.wasm')) {
    const module = decode(new Uint8Array(readFileSync(path)), { features: WASM2 });
    validate(module, WASM2);
    return { module, ir: translate(module, WASM2), features: WASM2 };
  }
  const { module, ir } = readMid(readFileSync(path, 'utf8'));
  return { module, ir, features: WASM2 };
}
