// build-fixtures.ts — compiles the C test programs (test/c/*.c) twice: for RV32 with ESP-IDF 5.4.2's gcc
// (`-O2 -march=rv32imafc_zicsr_zifencei -mabi=ilp32f -nostdlib`, libgcc linked, at a fixed address) and for the host
// with `cc -O2`. It writes, per program, test/fixtures/c/<name>.bin (the RV32 image from the link address),
// <name>.json (link address, end of .bss, symbols) and <name>.out (the host run's emit() values, u32 little-endian),
// which test/emu.test.ts and test/softfloat.test.ts use without the toolchain.
//
//   node --conditions=ctk-source tools/build-fixtures.ts [name...]     (no names: every program)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toolchainBinDir } from './toolchain.ts';

const BIN = toolchainBinDir();
const tool = (t: string) => join(BIN, `riscv32-esp-elf-${t}`);
const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../test/c');
const out = join(here, '../test/fixtures/c');
mkdirSync(out, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), 'rv32-c-'));
const f = (x: string) => join(dir, x);

export const LINK_BASE = 0x48000000;
const FLAGS = ['-O2', '-march=rv32imafc_zicsr_zifencei', '-mabi=ilp32f', '-ffp-contract=off', '-fno-math-errno', '-nostdlib', '-ffreestanding', '-fno-pic', '-Wl,--no-warn-rwx-segments'];
writeFileSync(
  f('link.ld'),
  `ENTRY(main)\nSECTIONS {\n  . = 0x${LINK_BASE.toString(16)};\n  .text : { *(.text.startup .text.startup.*) *(.text .text.*) }\n` +
    `  .rodata : { *(.rodata .rodata.* .srodata .srodata.*) }\n  .data : { *(.data .data.* .sdata .sdata.*) }\n` +
    `  .bss : { *(.bss .bss.* .sbss .sbss.* COMMON) }\n  __end = .;\n` +
    `  /DISCARD/ : { *(.riscv.attributes) *(.comment) *(.note*) *(.eh_frame*) }\n}\n`,
);
const gccVersion = execFileSync(tool('gcc'), ['--version'], { encoding: 'utf8' }).split('\n')[0];
const hostVersion = execFileSync('cc', ['--version'], { encoding: 'utf8' }).split('\n')[0];
const only = process.argv.slice(2);
for (const file of readdirSync(src).filter((n) => n.endsWith('.c') && (!only.length || only.includes(n.slice(0, -2))))) {
  const name = file.slice(0, -2);
  const elf = f(`${name}.elf`);
  execFileSync(tool('gcc'), [...FLAGS, '-T', f('link.ld'), '-o', elf, join(src, file), '-lgcc']);
  execFileSync(tool('objcopy'), ['-O', 'binary', '-R', '.bss', elf, f(`${name}.bin`)]);
  const syms: Record<string, number> = {};
  for (const l of execFileSync(tool('nm'), [elf], { encoding: 'utf8' }).split('\n')) {
    const m = /^([0-9a-f]+) [TtDdBbRrA] (\S+)$/.exec(l);
    if (m) syms[m[2]!] = parseInt(m[1]!, 16);
  }
  const image = readFileSync(f(`${name}.bin`));
  writeFileSync(join(out, `${name}.bin`), image);
  let values: number[] = [];
  if (name !== 'softfloat') {
    execFileSync('cc', ['-O2', '-ffp-contract=off', '-fno-math-errno', '-o', f(`${name}.host`), join(src, file), '-lm']);
    values = execFileSync(f(`${name}.host`), { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n').map(Number);
    const buf = new Uint8Array(4 * values.length);
    const dv = new DataView(buf.buffer);
    values.forEach((v, i) => dv.setUint32(4 * i, v, true));
    writeFileSync(join(out, `${name}.out`), buf);
  }
  writeFileSync(
    join(out, `${name}.json`),
    JSON.stringify({ gcc: gccVersion, flags: FLAGS.join(' ') + ' -lgcc', host: `${hostVersion}, -O2 -ffp-contract=off -fno-math-errno`, base: LINK_BASE, end: syms.__end, syms }, null, 1) + '\n',
  );
  console.log(`${name}: ${image.length} bytes of image, .bss to 0x${syms.__end!.toString(16)}, ${values.length} host values`);
}
rmSync(dir, { recursive: true });
