// c-fixture.ts — loads a C program built by tools/build-fixtures.ts into a Machine: the image (rwx, .bss zeroed) at
// its link address and a 64 KiB stack; emit() (ecall, a7 = 1) appends a0 to `out`.
import { readFileSync } from 'node:fs';
import { Machine, Rv32Fault } from '@go-go-golems/rv32';

export const STACK_TOP = 0x4ff10000;
export interface Program {
  m: Machine;
  syms: Record<string, number>;
  out: number[];
  host: number[];
  meta: { gcc: string; flags: string; host: string; base: number; end: number };
}

export function loadProgram(name: string, { checks = true } = {}): Program {
  const dir = new URL('./fixtures/c/', import.meta.url);
  const meta = JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8'));
  const bin = new Uint8Array(readFileSync(new URL(`${name}.bin`, dir)));
  const m = new Machine({ checks });
  const image = new Uint8Array(meta.end - meta.base + 16);
  image.set(bin);
  m.map('image', meta.base, image, 'rwx');
  m.map('stack', STACK_TOP - 0x10000, 0x10000, 'rw');
  m.x[2] = STACK_TOP;
  const out: number[] = [];
  m.onEcall = (m) => {
    if (m.x[17] !== 1) throw new Rv32Fault(`ecall ${m.x[17]}`, m.pc - 4);
    out.push(m.x[10]! >>> 0);
  };
  let host: number[] = [];
  try {
    const b = readFileSync(new URL(`${name}.out`, dir));
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    host = Array.from({ length: b.length / 4 }, (_, i) => dv.getUint32(4 * i, true));
  } catch {}
  return { m, syms: meta.syms, out, host, meta };
}
