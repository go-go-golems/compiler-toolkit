// toolchain.ts — where ESP-IDF 5.4.2's RISC-V tools are: riscv32-esp-elf-* on PATH (after
// `source ~/esp/esp-idf-5.4.2/export.sh`), else $RV32_TOOLCHAIN_BIN, else the esp-14.2.0_20241119 install.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';

export function toolchainBinDir(): string {
  let dir = '';
  try {
    dir = dirname(execFileSync('sh', ['-c', 'command -v riscv32-esp-elf-as'], { encoding: 'utf8' }).trim());
  } catch {}
  if (!dir || dir === '.') dir = process.env.RV32_TOOLCHAIN_BIN ?? join(homedir(), '.espressif/tools/riscv32-esp-elf/esp-14.2.0_20241119/riscv32-esp-elf/bin');
  if (!existsSync(join(dir, 'riscv32-esp-elf-as'))) throw new Error(`no riscv32-esp-elf toolchain at ${dir}`);
  return dir;
}
