import { rv32Listing } from './rv32-listing.ts';
import type { Recorded } from './rv32-listing.ts';
import { compileMid } from '@go-go-golems/ctk-backend';
import { compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';
import { printAs } from '@go-go-golems/rv32';
import type { WasmModule, Features } from '@go-go-golems/ctk-mid';

export interface NativeBackends {
  compileMid(m: WasmModule, ir: any, opts: { target: 'x64' | 'a64'; features?: Features }): { asm: string };
  compileRv32(m: WasmModule, ir: any, opts: { features?: Features }): { asm: string; image: Uint8Array; inspect: (index: Record<string, number>, recorded: Recorded) => ReturnType<typeof rv32Listing> };
}

export const backends: NativeBackends = {
  compileMid: (m, ir, o) => ({ asm: compileMid(m, ir, o).asm }),
  compileRv32: (m, ir, o) => {
    const r = compileRv32Mid(m, ir, { ...o, keepOrigins: true });
    return { asm: printAs(r.funcs), image: r.image, inspect: (index, recorded) => rv32Listing(r, index, recorded) };
  },
};
