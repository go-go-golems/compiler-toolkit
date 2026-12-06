// 61-rv32-bench.ts — the 13 benchmarks (apps/wasm/bench/src) on the RV32 backend, on the emulator with the P4 cycle
// model: each benchmark built to wasm32 (clang, rust-lld: bench/build.ts's flags), compiled by compileRv32Image, run
// at a small n under the emulator runtime's P4 layout (contexts and stack in SRAM, code in flash, memory in PSRAM).
// Checks the checksum against the same C built natively (x86-64, bench/build.ts's native flags, through a driver of
// our own) and, as a reference, runs the same C compiled by ESP-IDF's gcc -O2 for the P4 (rv32imafc, ilp32f) on the
// same model and map. No host timing: the numbers are the model's cycles and retired instructions.
//
//   node --conditions=ctk-source 61-rv32-bench.ts [--div D] [--only a,b] [--work DIR] [--limit INSTRUCTIONS]
//     n = max(1, round(nInterp / D)) (bench/benchmarks.ts's n for wazero's interpreter; D defaults to 1); a run that
//     needs more than --limit instructions (default 4e8; the cycle model does about 7 M a second) is reported as such;
//     --checksums-only runs our code on the bare emulator (much faster), compares checksums, and skips gcc
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CycleModel, Machine, P4_V1 } from '@go-go-golems/rv32';
import { benchmarks } from '../../../../../../apps/wasm/bench/benchmarks.ts';
import { findRustLld, nativeCflags, wasmCflags, wasmLdflags } from '../../../../../../apps/wasm/bench/build.ts';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';
import { EmuRuntime, P4_LAYOUT } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';
import { toolchainBinDir } from '../../../../../../packages/rv32/tools/toolchain.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../../../../..');
const benchDir = join(root, 'apps/wasm/bench');
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const div = Number(opt('--div', '1'));
const limit = Number(opt('--limit', '4e8'));
const checksumsOnly = argv.includes('--checksums-only');
const only = opt('--only', '').split(',').filter(Boolean);
const work = resolve(opt('--work', join(root, 'apps/wasm/out/rv32-bench')));
mkdirSync(work, { recursive: true });
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const gccBin = toolchainBinDir();
const gcc = (t: string) => join(gccBin, `riscv32-esp-elf-${t}`);

// a native checksum driver: dlopen the shared object, call bench_run(n) once
const driver = join(work, 'checksum-native');
writeFileSync(
  join(work, 'checksum.c'),
  `#include <dlfcn.h>\n#include <stdio.h>\n#include <stdlib.h>\n#include <stdint.h>\nint main(int c, char **v) {\n` +
    `  void *h = dlopen(v[1], RTLD_NOW); if (!h) { fprintf(stderr, "%s\\n", dlerror()); return 1; }\n` +
    `  uint32_t n = (uint32_t)strtoul(v[2], 0, 10);\n  if (v[3][1] == '6') printf("%llu\\n", (unsigned long long)((uint64_t (*)(uint32_t))dlsym(h, "bench_run"))(n));\n` +
    `  else printf("%u\\n", ((uint32_t (*)(uint32_t))dlsym(h, "bench_run"))(n));\n  return 0;\n}\n`,
);
sh('clang', ['-O2', '-o', driver, join(work, 'checksum.c')]);

// gcc's reference build: .text/.rodata in flash, .data/.bss in PSRAM, as the Wasm images and memories are
const GCC_TEXT = 0x42000000,
  GCC_DATA = 0x48000000;
writeFileSync(
  join(work, 'gcc.ld'),
  `ENTRY(bench_run)\nSECTIONS {\n  . = 0x${GCC_TEXT.toString(16)};\n  .text : { *(.text .text.*) }\n  .rodata : { *(.rodata .rodata.* .srodata .srodata.*) }\n` +
    `  . = 0x${GCC_DATA.toString(16)};\n  .data : { *(.data .data.* .sdata .sdata.*) }\n  .bss : { *(.bss .bss.* .sbss .sbss.* COMMON) }\n  __end = .;\n` +
    `  /DISCARD/ : { *(.riscv.attributes) *(.comment) *(.note*) *(.eh_frame*) }\n}\n`,
);
writeFileSync(join(work, 'errno.c'), 'static int e; int *__errno(void) { return &e; }\n');
const GCC_FLAGS = ['-O2', '-march=rv32imafc_zicsr_zifencei', '-mabi=ilp32f', '-ffreestanding', '-nostdlib', '-fno-math-errno', '-fno-pic', '-Wl,--no-warn-rwx-segments'];

interface Row {
  name: string;
  n: number;
  native: string;
  rv32: string;
  ok: boolean;
  cycles: number;
  instret: number;
  gccCycles: number;
  gccInstret: number;
  gccOk: boolean;
  text: number;
  gccText: number;
}
const rows: Row[] = [];
const fmt = (x: number) => (x >= 1e9 ? `${(x / 1e9).toFixed(2)} G` : x >= 1e6 ? `${(x / 1e6).toFixed(2)} M` : x >= 1e3 ? `${(x / 1e3).toFixed(1)} k` : String(x));
for (const b of benchmarks) {
  if (only.length && !only.includes(b.name)) continue;
  const n = Math.max(1, Math.round(b.nInterp / div));
  const src = join(benchDir, 'src', `${b.name}.c`);
  const wasmFile = join(work, `${b.name}.wasm`);
  sh('clang', [...wasmCflags, '-c', src, '-o', `${wasmFile}.o`]);
  sh(findRustLld(), [...wasmLdflags, '-o', wasmFile, `${wasmFile}.o`]);
  sh('clang', [...nativeCflags, '-o', join(work, `${b.name}.so`), src]);
  const native = sh(driver, [join(work, `${b.name}.so`), String(n), b.result]).trim();

  // ours
  const out = compileRv32Image(new Uint8Array(readFileSync(wasmFile)));
  const rt = new EmuRuntime({ checks: false, layout: P4_LAYOUT });
  rt.stepLimit = limit;
  const cm = new CycleModel(rt.m, P4_V1);
  if (!checksumsOnly) rt.exec = limit => cm.run(limit);
  const inst = rt.instantiate(out.image, () => undefined);
  const run = inst.exports.get('bench_run');
  if (!run || run.kind !== 'func') throw new Error(`${b.name}: no bench_run`);
  const c0 = cm.counters();
  let rv32 = 'over the limit';
  try {
    const [res] = rt.call(run.value, [BigInt(n)]);
    rv32 = (b.result === 'i64' ? res : res & 0xffffffffn).toString();
  } catch (e) {
    if (!/stopped \(limit\)/.test((e as Error).message)) throw e;
  }
  const c1 = cm.counters();

  if (checksumsOnly) {
    const row = { name: b.name, n, native, rv32, ok: native === rv32, instret: rt.m.counters.insts };
    console.log(JSON.stringify(row));
    continue;
  }
  // gcc for the P4
  const elf = join(work, `${b.name}.gcc.elf`);
  sh(gcc('gcc'), [...GCC_FLAGS, '-T', join(work, 'gcc.ld'), '-o', elf, src, join(work, 'errno.c'), '-lm', '-lgcc']);
  sh(gcc('objcopy'), ['-O', 'binary', '-j', '.text', '-j', '.rodata', elf, `${elf}.text`]);
  sh(gcc('objcopy'), ['-O', 'binary', '-j', '.data', elf, `${elf}.data`]);
  const syms = Object.fromEntries(
    sh(gcc('nm'), [elf])
      .split('\n')
      .map(l => /^([0-9a-f]+) \S (\S+)$/.exec(l))
      .filter(m => m)
      .map(m => [m![2], parseInt(m![1], 16)]),
  ) as Record<string, number>;
  const m = new Machine({ checks: false });
  const text = new Uint8Array(readFileSync(`${elf}.text`));
  m.map('text', GCC_TEXT, text, 'rx');
  const data = new Uint8Array(Math.max(16, syms.__end - GCC_DATA));
  data.set(new Uint8Array(readFileSync(`${elf}.data`)));
  m.map('data', GCC_DATA, data, 'rw');
  m.map('stack', P4_LAYOUT.stack[0], P4_LAYOUT.stack[1], 'rw');
  const gm = new CycleModel(m, P4_V1);
  const g = gm.call(syms.bench_run, [n], { sp: P4_LAYOUT.stack[0] + P4_LAYOUT.stack[1], limit });
  const gres = b.result === 'i64' ? ((BigInt(m.x[11] >>> 0) << 32n) | BigInt(m.x[10] >>> 0)).toString() : String(g.a0 >>> 0);
  const row: Row = {
    name: b.name,
    n,
    native,
    rv32,
    ok: native === rv32,
    cycles: c1.cycles - c0.cycles,
    instret: c1.instret - c0.instret,
    gccCycles: g.cycles,
    gccInstret: g.instret,
    gccOk: gres === native && g.reason === 'return',
    text: out.assembled.bytes.length,
    gccText: text.length,
  };
  rows.push(row);
  console.log(JSON.stringify(row));
}
if (checksumsOnly) process.exit(0);
const over = (r: Row) => r.rv32 === 'over the limit' || !r.gccOk;
console.log('\n| benchmark | n | checksum (native) | rv32 = native | cycles (ours) | instret (ours) | cycles (gcc -O2) | instret (gcc) | ours / gcc (cycles) | code bytes ours / gcc |');
console.log('|---|---:|---:|:---:|---:|---:|---:|---:|---:|---:|');
for (const r of rows)
  console.log(
    `| ${r.name} | ${r.n} | ${r.native} | ${r.ok ? 'yes' : r.rv32 === 'over the limit' ? `over ${fmt(limit)} instructions` : 'NO'}${r.gccOk ? '' : ' (gcc: no)'} | ${fmt(r.cycles)} | ${fmt(r.instret)} | ${fmt(r.gccCycles)} | ${fmt(r.gccInstret)} | ${over(r) ? '—' : (r.cycles / r.gccCycles).toFixed(2)} | ${r.text} / ${r.gccText} |`,
  );
writeFileSync(join(work, 'results.json'), JSON.stringify(rows, null, 2));
