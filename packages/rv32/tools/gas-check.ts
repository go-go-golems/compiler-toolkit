// gas-check.ts — the encoder against GNU as + ld (ESP-IDF 5.4.2's binutils 2.43.1) on the generated corpus
// (test/corpus.ts): each unit is printed (src/print.ts), assembled with `as -march=rv32imafc_zicsr_zifencei
// -mabi=ilp32f`, linked at its base (relaxing with rvc, --no-relax without), and its `.text` compared byte for byte
// with `assemble`'s. GNU's size and CRC per unit are recorded in test/fixtures/gas-corpus.json, which the unit tests
// compare against without the toolchain.
//
//   node --conditions=ctk-source tools/gas-check.ts [--only REGEX] [--keep] [--no-write]     exit 1 on any difference
// The toolchain: riscv32-esp-elf-* on PATH (source ~/esp/esp-idf-5.4.2/export.sh), else $RV32_TOOLCHAIN_BIN, else
// ~/.espressif/tools/riscv32-esp-elf/esp-14.2.0_20241119/riscv32-esp-elf/bin.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemble, printAs, linkerScript, crc32, disasm } from '@go-go-golems/rv32';
import { corpus } from '../test/corpus.ts';

const argv = process.argv.slice(2);
const only = argv.includes('--only') ? new RegExp(argv[argv.indexOf('--only') + 1]!) : null;
const keep = argv.includes('--keep');
const write = !argv.includes('--no-write') && !only;

export function toolchainBin(): string {
  try {
    const p = execFileSync('sh', ['-c', 'command -v riscv32-esp-elf-as'], { encoding: 'utf8' }).trim();
    if (p) return dirname(p);
  } catch {}
  if (process.env.RV32_TOOLCHAIN_BIN) return process.env.RV32_TOOLCHAIN_BIN;
  return join(homedir(), '.espressif/tools/riscv32-esp-elf/esp-14.2.0_20241119/riscv32-esp-elf/bin');
}
const BIN = toolchainBin();
const tool = (t: string) => join(BIN, `riscv32-esp-elf-${t}`);
if (!existsSync(tool('as'))) throw new Error(`no toolchain at ${BIN}`);
const version = execFileSync(tool('as'), ['--version'], { encoding: 'utf8' }).split('\n')[0];

const dir = mkdtempSync(join(tmpdir(), 'rv32-gas-'));
const f = (x: string) => join(dir, x);
const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, '../test/fixtures/gas-corpus.json');

const units = corpus().filter((u) => !only || only.test(u.name));
// the disassembler against objdump -d -M no-aliases on GNU's bytes: the text after the hex column, without objdump's
// `<symbol>` annotations and `#` comments
let disLines = 0, disBad = 0;
function checkDisasm(name: string, base: number, gas: Uint8Array, end: number) {
  const want = new Map<number, string>();
  for (const l of execFileSync(tool('objdump'), ['-d', '-M', 'no-aliases', f('t.elf')], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n')) {
    const m = /^\s*([0-9a-f]+):\t[0-9a-f ]+\t(.*)$/.exec(l);
    if (m) want.set(parseInt(m[1]!, 16), m[2]!.replace(/\s*<[^>]*>/g, '').replace(/\s*#.*$/, '').trim());
  }
  for (const l of disasm(gas, base, { to: end - base })) {
    const [a, , text] = l.split('\t');
    const at = parseInt(a!, 16);
    // objdump prints a branch or jump target of an ELF with symbols as bare hex (then `<symbol>`)
    const ours = l.slice(l.indexOf('\t', l.indexOf('\t') + 1) + 1).trim().replace(/^((?:c\.)?(?:b\w+|j|jal)\t(?:[^,]*,)*)0x/, '$1');
    const theirs = want.get(at);
    if (theirs === undefined) continue;
    disLines++;
    if (theirs !== ours) {
      if (++disBad <= 12) console.log(`${name} ${a}: objdump "${theirs}", ours "${ours}"`);
    }
    void text;
  }
}
const record: Record<string, { size: number; crc: number }> = {};
let bad = 0, insts = 0, bytes = 0, c16 = 0;
const calls = { far: 0, jal: 0, cjal: 0 };
const t0 = Date.now();
for (const u of units) {
  writeFileSync(f('t.S'), printAs(u.funcs, { rvc: u.rvc }));
  writeFileSync(f('link.ld'), linkerScript(u.base, u.syms));
  execFileSync(tool('as'), ['-march=rv32imafc_zicsr_zifencei', '-mabi=ilp32f', '-o', f('t.o'), f('t.S')]);
  execFileSync(tool('ld'), [...(u.rvc ? [] : ['--no-relax']), '-T', f('link.ld'), '-o', f('t.elf'), f('t.o')]);
  execFileSync(tool('objcopy'), ['-O', 'binary', '-j', '.text', f('t.elf'), f('t.bin')]);
  const gas = new Uint8Array(readFileSync(f('t.bin')));
  if (!argv.includes('--no-objdump')) {
    // code only: the jump tables (data) follow it
    const tabs = u.funcs.flatMap((fn) => (fn.tables ?? []).map((t) => t.name));
    const e0 = assemble(u.funcs, { base: u.base, syms: u.syms, rvc: u.rvc });
    checkDisasm(u.name, u.base, gas, Math.min(u.base + gas.length, ...tabs.map((t) => e0.symbols.get(t)!)));
  }
  record[u.name] = { size: gas.length, crc: crc32(gas) };
  const e = assemble(u.funcs, { base: u.base, syms: u.syms, rvc: u.rvc });
  insts += e.insts;
  bytes += e.size;
  c16 += e.c16;
  for (const k of ['far', 'jal', 'cjal'] as const) calls[k] += e.calls[k];
  let first = -1;
  for (let i = 0; i < Math.max(gas.length, e.bytes.length); i++)
    if (gas[i] !== e.bytes[i]) {
      first = i;
      break;
    }
  if (first >= 0) {
    bad++;
    console.log(`${u.name}: DIFFER at +0x${first.toString(16)} (ours ${e.bytes.length} bytes, as/ld ${gas.length})`);
    writeFileSync(f(`bad-${u.name}.S`), printAs(u.funcs, { rvc: u.rvc }));
    writeFileSync(f(`bad-${u.name}.ours.bin`), e.bytes);
    writeFileSync(f(`bad-${u.name}.gas.bin`), gas);
    if (bad <= 3) {
      const dis = (file: string) =>
        execFileSync(tool('objdump'), ['-D', '-b', 'binary', '-m', 'riscv:rv32', '-M', 'no-aliases', `--adjust-vma=0x${u.base.toString(16)}`, `--start-address=0x${(u.base + Math.max(0, first - 8)).toString(16)}`, `--stop-address=0x${(u.base + first + 12).toString(16)}`, file], { encoding: 'utf8' })
          .split('\n').filter((l) => /^\s+[0-9a-f]+:/.test(l)).join('\n');
      console.log('  as/ld:\n' + dis(f(`bad-${u.name}.gas.bin`)) + '\n  ours:\n' + dis(f(`bad-${u.name}.ours.bin`)));
    }
  }
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);
if (disLines) console.log(`disassembler: ${disLines} lines against objdump -M no-aliases, ${disBad} differ`);
console.log(`${version}`);
console.log(`${units.length} units, ${insts} instructions (${c16} compressed), ${bytes} bytes, calls far/jal/c.jal ${calls.far}/${calls.jal}/${calls.cjal}: ${bad} differ (${secs} s)`);
if (write && !bad) {
  writeFileSync(fixture, JSON.stringify({ toolchain: version, units: record }, null, 1) + '\n');
  console.log(`recorded ${fixture}`);
}
if (!keep && !bad) rmSync(dir, { recursive: true });
else console.log(`files in ${dir}`);
process.exit(bad || disBad ? 1 : 0);
