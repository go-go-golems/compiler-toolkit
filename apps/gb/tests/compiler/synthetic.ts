// synthetic.mjs — a small Game Boy program, written for these tests (no commercial ROM), and what the compiler makes of
// it: a 32 KB ROM whose entry at 0x100 jumps to a loop at 0x150 that counts B down, stores A, calls an increment of
// (0xC100) and starts again. Discovery with an empty profile finds it, and the zero-filled restart vectors (NOPs).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from '../../compiler/frontend/discover.ts';
import { recordsOf, crc32 } from '../../compiler/frontend/records.ts';
import { compileRegion } from '../../compiler/compile.ts';
import { encode } from '../../compiler/rv32/encode.ts';

const here = dirname(fileURLToPath(import.meta.url));

export function syntheticRom() {
  const rom = new Uint8Array(0x8000);
  rom.set([0x00, 0xc3, 0x50, 0x01], 0x100); //                       nop; jp 0x150
  rom.set([0x3e, 0x10, 0x47, 0x05, 0x20, 0xfd], 0x150); //           ld a,16; ld b,a; loop: dec b; jr nz,loop
  rom.set([0xea, 0x00, 0xc0, 0xcd, 0x60, 0x01, 0xc3, 0x50, 0x01], 0x156); // ld (0xc000),a; call 0x160; jp 0x150
  rom.set([0x21, 0x00, 0xc1, 0x7e, 0x3c, 0x77, 0xc9], 0x160); //     ld hl,0xc100; ld a,(hl); inc a; ld (hl),a; ret
  return rom;
}

// the gb_t layout and the encoding base and symbols of the golden tables (tests/golden/sml.json; no ROM data in it)
export function goldenSetup() {
  const gold = JSON.parse(readFileSync(join(here, '..', 'golden', 'sml.json'), 'utf8'));
  const base = parseInt(gold.encode.base, 16);
  const syms = Object.fromEntries(Object.entries(gold.encode.syms).map(([k, v]) => [k, parseInt(v, 16)]));
  return { L: gold.inputs.layout, base, syms };
}

const hex = (x) => (x >>> 0).toString(16).padStart(8, '0');

// one row per region: [blocks, instructions, norvc bytes, norvc CRC, rvc bytes, rvc CRC]
export function syntheticRows() {
  const rom = syntheticRom();
  const { L, base, syms } = goldenSetup();
  const { regions } = recordsOf(rom, D.emptyProfile(), 32);
  return {
    regions,
    rows: regions.map((rec, k) => {
      const r = compileRegion(rom, rec, k, { L, tag: 'synth' });
      const a = encode(r.tm, r.fns, { base, syms, rvc: false });
      const b = encode(r.tm, r.fns, { base, syms, rvc: true });
      return [rec.length, rec.reduce((s, x) => s + x[2], 0), a.size, hex(crc32(a.bytes)), b.size, hex(crc32(b.bytes))];
    }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(syntheticRows()));
