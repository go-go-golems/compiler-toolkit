// p4.ts — the host side of the p4wasm firmware (apps/wasm/p4/firmware) on the PicoCalc's ESP32-P4.
//
//   node apps/wasm/p4/host/p4.ts info                    firmware, chip, clocks, caches, PSRAM
//   node apps/wasm/p4/host/p4.ts cmd 'LINE'              one console command; prints the reply
//   node apps/wasm/p4/host/p4.ts isa [--out FILE]        the ISA probe; a table, and the JSON lines in FILE
//   node apps/wasm/p4/host/p4.ts exec                    hand-made RV32 functions run from the executable PSRAM alias
//   node apps/wasm/p4/host/p4.ts mmu                     memory growth at a fixed base through the PSRAM MMU
//   node apps/wasm/p4/host/p4.ts bench NAME N [W R]      one benchmark
//   node apps/wasm/p4/host/p4.ts suite [--runs R] [--warmup W] [--only a,b] [--no-write] [--note TEXT]
//        every benchmark at its P4 n (apps/wasm/bench/p4.ts) natively on the board; checksums against a host build
//        of the same C at the same n; writes apps/wasm/bench/results/<date>-picocalc-p4.{json,md}
//   node apps/wasm/p4/host/p4.ts host-checksums [--only a,b]   only the host side
//
// The engines build (apps/wasm/p4/firmware/CMakeLists.txt):
//   node apps/wasm/p4/host/p4.ts wasm-build [--wamrc PATH]
//        the benchmark modules with phase 0's wasm flags (apps/wasm/bench/build.ts) and wamrc's AOT files, into
//        apps/wasm/p4/build/wasm (embedded by the firmware), with manifest.json (tools, flags, sizes)
//   node apps/wasm/p4/host/p4.ts engine ENGINE NAME N [W R]       one benchmark on wamr-aot, wamr-interp or wasm3
//   node apps/wasm/p4/host/p4.ts engines --engine E [--runs R] [--warmup W] [--only a,b]
//        every benchmark on engine E at its P4 n; checksums against the host build; writes
//        apps/wasm/bench/results/<date>-picocalc-p4-<engine>.json
//   node apps/wasm/p4/host/p4.ts engines-report [--date D] [--native FILE]
//        native + every engine's results of that date in one table: apps/wasm/bench/results/<date>-picocalc-p4-engines.{json,md}
//
// P4 sizes (R3): apps/wasm/bench/p4.ts's `defines` go into every build above (the host checksums, the modules, the AOT
// files) and, through firmware/main/p4_sizes.cmake, into the firmware's native objects:
//   node apps/wasm/p4/host/p4.ts sizes [--check]    writes (or checks) firmware/main/p4_sizes.cmake
//
// Ours (CTK-007 R3: the RV32 backend's images on the firmware's runtime, wasmrt.c; every build has it):
//   node apps/wasm/p4/host/p4.ts ours-build [--only a,b]
//        compileRv32Image of build/wasm/NAME.wasm (wasm-build's modules, the ones WAMR runs) into build/ours/NAME.img
//   node apps/wasm/p4/host/p4.ts ours NAME N [W R]                one benchmark: upload, instantiate, w bench
//   node apps/wasm/p4/host/p4.ts ours-suite [--runs R] [--warmup W] [--only a,b] [--no-write] [--out FILE]
//        every benchmark at its P4 n; checksums against the host build; FILE, else apps/wasm/bench/results/<date>-picocalc-p4-ours-runs.json
//
// No command overwrites a results file: when <name>.json (or .md) exists it writes <name>-2.json, -3, … instead.
//   node apps/wasm/p4/host/p4.ts ours-report [--date D] [--native FILE] [--wamr FILE] [--ours FILE]
//        native, WAMR AOT and ours in one table: apps/wasm/bench/results/<date>-picocalc-p4-ours.{json,md}
//
// Run it with node --conditions=ctk-source (the ours commands compile with the toolkit's sources).
// Take the board lease first (gb-riscv32 tools/board-lock.sh acquire <role>); one process on the port at a time.
// $P4_PORT overrides the port.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findTools, nativeCflags, toolVersions, wasmCflags, wasmLdflags, warnings } from '../../bench/build.ts';
import { type P4Benchmark, p4Benchmarks, p4Defines } from '../../bench/p4.ts';
import { Port } from './serial.ts';
import { uploadImage, wInst } from './wasmrt.ts';

const hostDir = dirname(fileURLToPath(import.meta.url));
const p4Dir = resolve(hostDir, '..');
const benchDir = resolve(p4Dir, '..', 'bench');
const repoRoot = resolve(p4Dir, '..', '..', '..');
const hostBuild = join(p4Dir, 'build', 'host');
const wasmBuild = join(p4Dir, 'build', 'wasm');
const oursBuild = join(p4Dir, 'build', 'ours');
const sizesCmake = join(p4Dir, 'firmware', 'main', 'p4_sizes.cmake');
/** The RV32 backend, imported at run time: its sources are type-checked by apps/wasm's tsconfig, not this one's. */
interface Rv32Out {
  image: Uint8Array;
  assembled: { bytes: Uint8Array };
  meta: { exports: { name: string; kind: string }[]; mem: unknown; imports: unknown[] };
}
const compilerModule = '../../src/backend/rv32/compile.ts';
async function loadCompiler(): Promise<(wasm: Uint8Array) => Rv32Out> {
  return ((await import(compilerModule)) as { compileRv32Image: (wasm: Uint8Array) => Rv32Out }).compileRv32Image;
}
const resultsDir = join(benchDir, 'results');
const defaultWamrc = resolve(repoRoot, '..', '_third_party', 'wamr-2.4.6', 'wamr-compiler', 'build', 'wamrc');
/**
 * wamrc for the P4's HP core as ESP-IDF compiles for it (rv32imafc, ilp32f), at wamrc's defaults otherwise: opt level
 * 3, and bounds checks on (the default for a 32-bit target, which has no guard-page bounds checking).
 */
export const wamrcFlags = ['--target=riscv32', '--target-abi=ilp32f', '--cpu=generic-rv32', '--cpu-features=+m,+a,+f,+c'];
export const engines = ['wamr-aot', 'wamr-interp', 'wasm3'] as const;

const today = (): string => {
  const now = new Date(); // the local date, as phase 0's results files
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const engineConfig: Record<string, string> = {
  'wamr-aot':
    'WAMR 2.4.6 (tag WAMR-2.4.6, commit 0fa4211) AOT: modules compiled by wamrc (flags below; bounds checks on), loaded ' +
    'by WAMR\'s ESP-IDF component (build-scripts/esp-idf/wamr, release, sdkconfig.engines) built with ESP-IDF\'s flags; ' +
    'AOT code in PSRAM (an executable alias, engines.c), linear memory in PSRAM, 64 KB exec-env stack',
  'wamr-interp':
    'WAMR 2.4.6 (tag WAMR-2.4.6, commit 0fa4211) fast interpreter (CONFIG_WAMR_INTERP_FAST, normal loader), the same ' +
    'component and build; linear memory in PSRAM, 64 KB wasm stack',
  wasm3:
    'wasm3 main 28ecb9a, configured as its ESP-IDF example: -O3 -freorder-blocks -DESP32 -DM3_IN_IRAM, m3_core/m3_exec/' +
    'm3_compile in IRAM, ESP32 defaults (d_m3MaxFunctionStackHeight 256, d_m3CodePageAlignSize 1024); 64 KB runtime ' +
    'stack; linear memory in PSRAM (malloc)',
};
const geomean = (xs: readonly number[]): number => Math.exp(xs.reduce((a, x) => a + Math.log(x), 0) / xs.length);

type Json = Record<string, unknown>;

function parseArgs(argv: string[]): { pos: string[]; opt: Record<string, string | true> } {
  const pos: string[] = [];
  const opt: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--') || k === 'no-write') opt[k] = true;
      else opt[k] = argv[++i]!;
    } else pos.push(a);
  }
  return { pos, opt };
}

function withPort<T>(f: (p: Port) => T, echo = true): T {
  const p = new Port();
  p.echo = echo;
  try {
    return f(p);
  } finally {
    p.close();
  }
}

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

// ------------------------------------------------------------------ host checksums
/** Builds src/<name>.c natively with phase 0's flags and runs it at n once: the checksum the board must match. */
export function hostChecksum(b: P4Benchmark): string {
  mkdirSync(hostBuild, { recursive: true });
  const driver = join(hostBuild, 'bench-native');
  if (!existsSync(driver))
    execFileSync('clang', ['-O2', ...warnings, '-o', driver, join(benchDir, 'driver', 'native.c')]);
  const so = join(hostBuild, `${b.name}.so`);
  execFileSync('clang', [...nativeCflags, ...warnings, ...p4Defines(b), '-o', so, join(benchDir, 'src', `${b.name}.c`)]);
  const args = [so, String(b.n), '--runs', '1', '--warmup', '0', '--name', b.name, '--engine', 'host-native'];
  if (b.result === 'i64') args.push('--result', 'i64');
  const out = JSON.parse(execFileSync(driver, args, { encoding: 'utf8' })) as { checksum: string };
  return out.checksum;
}

// ------------------------------------------------------------------ P4 sizes in the firmware
function sizesText(): string {
  const L = [
    '# Generated by `node apps/wasm/p4/host/p4.ts sizes` from apps/wasm/bench/p4.ts (do not edit; rerun it): the P4',
    '# sizes of the benchmarks, -D overrides of their size macros for the firmware\'s native objects (CMakeLists.txt).',
  ];
  for (const b of p4Benchmarks) {
    const d = Object.entries(b.defines ?? {}).map(([k, v]) => `${k}=${v}`);
    if (d.length) L.push(`set(P4_SIZES_${b.name} ${d.join(' ')})`);
  }
  return `${L.join('\n')}\n`;
}
/** Throws when firmware/main/p4_sizes.cmake is not what bench/p4.ts says (rerun `p4.ts sizes`, rebuild). */
function checkSizes(): void {
  const have = existsSync(sizesCmake) ? readFileSync(sizesCmake, 'utf8') : '';
  if (have !== sizesText()) throw new Error(`${relative(repoRoot, sizesCmake)} is stale: run p4.ts sizes and rebuild the firmware`);
}
/** Throws when build/wasm (wasm-build's modules) were built at other sizes than bench/p4.ts says. */
function checkModuleSizes(names: readonly string[]): Json {
  const f = join(wasmBuild, 'manifest.json');
  if (!existsSync(f)) throw new Error('no build/wasm/manifest.json: run p4.ts wasm-build');
  const man = JSON.parse(readFileSync(f, 'utf8')) as Json & { modules: Json[] };
  for (const b of p4Benchmarks.filter((x) => names.includes(x.name))) {
    const m = man.modules.find((x) => x['name'] === b.name);
    if (!m || JSON.stringify(m['defines'] ?? []) !== JSON.stringify(p4Defines(b)))
      throw new Error(`build/wasm/${b.name}.wasm is not at the P4 size of bench/p4.ts: rerun p4.ts wasm-build`);
  }
  return man;
}

/** The board prints checksums in hex; the native driver in decimal. Both to a decimal string. */
const toDecimal = (hex: string): string => BigInt(hex).toString();

// ------------------------------------------------------------------ hand-made RV32 code for `exec`
const r = (f7: number, rs2: number, rs1: number, f3: number, rd: number, op: number) =>
  ((f7 << 25) | (rs2 << 20) | (rs1 << 15) | (f3 << 12) | (rd << 7) | op) >>> 0;
const i = (imm: number, rs1: number, f3: number, rd: number, op: number) =>
  (((imm & 0xfff) << 20) | (rs1 << 15) | (f3 << 12) | (rd << 7) | op) >>> 0;
const s = (imm: number, rs2: number, rs1: number, f3: number) =>
  ((((imm >> 5) & 0x7f) << 25) | (rs2 << 20) | (rs1 << 15) | (f3 << 12) | ((imm & 0x1f) << 7) | 0x23) >>> 0;
const le32 = (w: number) => [w & 0xff, (w >>> 8) & 0xff, (w >>> 16) & 0xff, (w >>> 24) & 0xff];
const le16 = (h: number) => [h & 0xff, (h >>> 8) & 0xff];
const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
const [ra, sp, s0, a0, a1, a2] = [1, 2, 8, 10, 11, 12];

/** f(a0, a1, host) = host(a0) + a1: a frame, a call out to the firmware through a2, a return. */
export const callOut = {
  name: 'call-out',
  asm: [
    'addi sp,sp,-16', 'sw ra,12(sp)', 'sw s0,8(sp)', 'mv s0,a1', 'jalr ra,0(a2)', 'add a0,a0,s0', 'lw s0,8(sp)',
    'lw ra,12(sp)', 'addi sp,sp,16', 'ret',
  ],
  bytes: [
    i(-16, sp, 0, sp, 0x13), s(12, ra, sp, 2), s(8, s0, sp, 2), i(0, a1, 0, s0, 0x13), i(0, a2, 0, ra, 0x67),
    r(0, s0, a0, 0, a0, 0x33), i(8, sp, 2, s0, 0x03), i(12, sp, 2, ra, 0x03), i(16, sp, 0, sp, 0x13),
    i(0, ra, 0, 0, 0x67),
  ].flatMap(le32),
  args: [10, 5],
  expect: 3 * 10 + 1 + 5, // exec_host(x) = 3x + 1
};

/** g(n) = n + (n-1) + ... + 1, a loop of compressed (RVC) instructions: c.li, c.add, c.addi, c.bnez, c.mv, c.jr. */
export const sumLoop = {
  name: 'rvc-loop',
  asm: ['c.li a1,0', 'loop: c.add a1,a0', 'c.addi a0,-1', 'c.bnez a0,loop', 'c.mv a0,a1', 'c.jr ra'],
  bytes: [0x4581, 0x95aa, 0x157d, 0xfd75, 0x852e, 0x8082].flatMap(le16),
  args: [100, 0],
  expect: 5050,
};

// ------------------------------------------------------------------ the results files
function resultPath(date: string): string {
  return freshPath(join(benchDir, 'results', `${date}-picocalc-p4.json`));
}

/** A results path that does not exist yet (nor its .md): base.json, else base-2.json, base-3.json, … (as bench/run.ts).
 *  Every results file this tool writes goes through it, so a run never overwrites a committed results file. */
function freshPath(base: string): string {
  const taken = (p: string) => existsSync(p) || existsSync(p.replace(/\.json$/, '.md'));
  if (!taken(base)) return base;
  for (let k = 2; ; k++) {
    const p = base.replace(/\.json$/, `-${k}.json`);
    if (!taken(p)) return p;
  }
}

interface P4Row {
  name: string;
  n: number;
  checksum: string;
  host_checksum: string;
  agree: boolean;
  median_cycles: number;
  median_ms: number;
  min_ms: number;
  max_ms: number;
  cycles: number[];
  instret: number[];
  us: number[];
  l2d_miss: number[];
  l1d_miss: number[];
  memory: string;
  working_set: string;
}

function renderMd(res: Json, rows: P4Row[]): string {
  const info = res['board'] as Json;
  const fw = info['fw'] as Json;
  const cache = info['cache'] as Json;
  const psram = info['psram'] as Json;
  const L: string[] = [];
  L.push(`# Native benchmarks on the PicoCalc's ESP32-P4 (${res['date']})`, '');
  L.push(
    `- **Board:** ESP32-P4 rev v${Math.floor(Number((info['chip'] as Json)['revision']) / 100)}.${Number((info['chip'] as Json)['revision']) % 100} (PicoCalc, Waveshare core), CPU ${Number(info['cpu_hz']) / 1e6} MHz configured, ` +
      `${(Number(info['measured_hz_core1']) / 1e6).toFixed(2)} MHz measured on core 1 (mcycle against esp_timer).`,
  );
  L.push(
    `- **Caches:** L1 I 16 KB per core, L1 D 64 KB, L2 ${Number(cache['l2_bytes']) / 1024} KB with ${cache['l2_line']}-byte lines; ` +
      `PSRAM ${Number(psram['bytes']) >> 20} MB at ${psram['mhz']} MHz (hex), code executed from PSRAM (XIP: ${psram['xip']}).`,
  );
  L.push(
    `- **Firmware:** ${fw['project']} ${fw['version']} (ELF sha256 ${fw['elf_sha256']}…), built ${fw['date']} ${fw['time']} with ESP-IDF ${fw['idf']}.`,
  );
  L.push(`- **Compiler:** ${res['compiler']}.`);
  L.push(`- **Method:** ${res['method']}`);
  L.push(`- **Checksums:** every benchmark's board checksum equals a host build of the same C at the same n: ${rows.every((x) => x.agree) ? 'yes' : '**no**'}.`);
  L.push('', '| benchmark | n | native ms (median) | min–max ms | Mcycles | checksum | = host | memory |', '|---|--:|--:|--:|--:|---|:-:|---|');
  for (const x of rows)
    L.push(
      `| ${x.name} | ${x.n} | ${x.median_ms.toFixed(1)} | ${x.min_ms.toFixed(1)}–${x.max_ms.toFixed(1)} | ${(x.median_cycles / 1e6).toFixed(1)} | \`${x.checksum}\` | ${x.agree ? 'yes' : '**NO**'} | ${x.memory} |`,
    );
  L.push('', 'The n of each benchmark and why are in `apps/wasm/bench/p4.ts`.', '');
  return L.join('\n');
}

// ------------------------------------------------------------------ commands
const commands: Record<string, (pos: string[], opt: Record<string, string | true>) => void | Promise<void>> = {
  info() {
    withPort((p) => console.log(JSON.stringify(Port.json(p.waitReady())[0], null, 2)));
  },

  cmd(pos) {
    withPort((p) => p.command(pos.join(' '), 600_000));
  },

  isa(_pos, opt) {
    const lines = withPort((p) => p.command('isa', 60_000), false);
    const rows = Port.json(lines);
    if (typeof opt['out'] === 'string') writeFileSync(opt['out'], `${lines.filter((l) => l.startsWith('#JSON ')).join('\n')}\n`);
    const byName = new Map<string, Json[]>();
    for (const x of rows) if (x['isa']) byName.set(String(x['isa']), [...(byName.get(String(x['isa'])) ?? []), x]);
    console.log('| ext | probe | core 0 | core 1 | result | expect |');
    console.log('|---|---|---|---|---|---|');
    for (const [, xs] of byName) {
      const c = (k: number) => {
        const x = xs.find((y) => y['core'] === k);
        if (!x) return '-';
        return x['executed'] ? (x['ok'] ? 'ok' : 'WRONG') : `trap ${x['mcause']}`;
      };
      const x = xs[0]!;
      console.log(`| ${x['ext']} | ${x['insn']} | ${c(0)} | ${c(1)} | ${x['result']} | ${x['expect'] ?? ''} |`);
    }
    for (const x of rows) if (x['isa_summary']) console.log(JSON.stringify(x));
  },

  exec() {
    withPort((p) => {
      for (const f of [callOut, sumLoop]) {
        const lines = p.command(`exec ${hex(f.bytes)} ${f.args.join(' ')}`, 10_000);
        const j = Port.json(lines)[0]!;
        console.log(
          `${f.name}: ${f.bytes.length} bytes, f(${f.args.join(', ')}) = ${j['result']} and ${j['result2']} (expected ${f.expect}): ${
            j['result'] === f.expect && j['result2'] === f.expect ? 'ok' : 'WRONG'
          }; cycles first ${j['cycles_first']}, second ${j['cycles_second']}; cache sync ${j['sync_cycles']}`,
        );
      }
    });
  },

  mmu() {
    withPort((p) => {
      p.command('mmu info', 10_000);
      p.command('mmu test', 60_000);
      p.command('mmu info', 10_000);
      p.command('mmu reset', 10_000);
    });
  },

  bench(pos) {
    const [name, n, w, rr] = pos;
    withPort((p) => p.command(`bench ${name} ${n} ${w ?? 1} ${rr ?? 5}`, 1_800_000));
  },

  'host-checksums'(_pos, opt) {
    const only = typeof opt['only'] === 'string' ? opt['only'].split(',') : null;
    for (const b of p4Benchmarks) if (!only || only.includes(b.name)) console.log(`${b.name} n=${b.n}: ${hostChecksum(b)}`);
  },

  suite(_pos, opt) {
    checkSizes();
    const runs = Number(opt['runs'] ?? 5);
    const warmup = Number(opt['warmup'] ?? 1);
    const only = typeof opt['only'] === 'string' ? opt['only'].split(',') : null;
    const set = p4Benchmarks.filter((b) => !only || only.includes(b.name));
    const date = today();
    const rows: P4Row[] = [];
    const raw: Json[] = [];
    let board: Json = {};
    withPort((p) => {
      board = Port.json(p.waitReady())[0]!;
      for (const b of set) {
        process.stderr.write(`${b.name} n=${b.n} (warm-up ${warmup}, ${runs} runs) ...\n`);
        const j = Port.json(p.command(`bench ${b.name} ${b.n} ${warmup} ${runs}`, 3_600_000))[0]!;
        raw.push(j);
        const hz = Number(board['measured_hz_core1']);
        const cycles = (j['cycles'] as number[]).map(Number);
        const ms = cycles.map((c) => (c / hz) * 1e3);
        const host = hostChecksum(b);
        const checksum = String(j['checksum']);
        const row: P4Row = {
          name: b.name, n: b.n, checksum, host_checksum: host,
          agree: toDecimal(checksum) === host && j['checksums_agree'] === true,
          median_cycles: median(cycles), median_ms: median(ms), min_ms: Math.min(...ms), max_ms: Math.max(...ms),
          cycles, instret: (j['instret'] as number[]).map(Number), us: (j['us'] as number[]).map(Number),
          l2d_miss: (j['l2d_miss'] as number[]).map(Number), l1d_miss: (j['l1d_miss'] as number[]).map(Number),
          memory: b.memory, working_set: b.workingSet,
        };
        rows.push(row);
        process.stderr.write(`  ${row.median_ms.toFixed(1)} ms, checksum ${checksum} ${row.agree ? '= host' : `!= host ${host}`}\n`);
      }
    }, false);
    const res: Json = {
      date,
      board,
      port: process.env['P4_PORT'] ?? 'by-id CH343',
      compiler:
        'riscv32-esp-elf-gcc 14.2.0 (esp-14.2.0_20241119), ESP-IDF 5.4.2 flags (-march=rv32imafc_zicsr_zifencei_xesppie ' +
        '-mabi=ilp32f -O2 -ffunction-sections -fstrict-volatile-bitfields -fno-jump-tables -fno-tree-switch-conversion ' +
        '-fasynchronous-unwind-tables -std=gnu17) plus -fno-data-sections -fno-tree-loop-distribute-patterns; f64 ' +
        'arithmetic from the P4 ROM\'s libgcc soft-float, sqrt from newlib\'s libm',
      method:
        `each time is the median of ${runs} timed calls of bench_run(n) on core 1 after ${warmup} untimed warm-up ` +
        'call(s), measured with mcycle and converted to ms with the measured clock; interrupts stay enabled (the 1 kHz ' +
        'FreeRTOS tick). The benchmarks\' static arrays are in PSRAM (mapped at 0x4A000000), behind the 256 KB L2.',
      config: 'apps/wasm/bench/p4.ts',
      host_checksums: 'clang -O2 with phase 0\'s native flags (apps/wasm/bench/build.ts) on the host, the same n and sizes',
      sizes: Object.fromEntries(set.map((b) => [b.name, p4Defines(b)])),
      rows,
      raw,
    };
    const md = renderMd(res, rows);
    console.log(md);
    if (!opt['no-write']) {
      const jp = resultPath(date);
      writeFileSync(jp, `${JSON.stringify(res, null, 1)}\n`);
      writeFileSync(jp.replace(/\.json$/, '.md'), md);
      process.stderr.write(`wrote ${relative(repoRoot, jp)} and .md\n`);
    }
    if (!rows.every((x) => x.agree)) process.exitCode = 1;
  },
  'wasm-build'(_pos, opt) {
    const wamrc = typeof opt['wamrc'] === 'string' ? opt['wamrc'] : defaultWamrc;
    if (!existsSync(wamrc)) throw new Error(`no wamrc at ${wamrc} (build it: CTK-007 diary 04)`);
    const tools = findTools();
    const versions = toolVersions(tools);
    const wamrcVersion = execFileSync(wamrc, ['--version'], { encoding: 'utf8' }).trim();
    mkdirSync(join(wasmBuild, 'obj'), { recursive: true });
    const modules: Json[] = [];
    for (const b of p4Benchmarks) {
      const src = join(benchDir, 'src', `${b.name}.c`);
      const obj = join(wasmBuild, 'obj', `${b.name}.wasm.o`);
      const wasm = join(wasmBuild, `${b.name}.wasm`);
      const aot = join(wasmBuild, `${b.name}.aot`);
      execFileSync(tools.clang, [...wasmCflags, ...warnings, ...p4Defines(b), '-c', src, '-o', obj]);
      execFileSync(tools.rustLld, [...wasmLdflags, '-o', wasm, obj]);
      const log = execFileSync(wamrc, [...wamrcFlags, '-o', aot, wasm], { encoding: 'utf8' });
      const m = { name: b.name, defines: p4Defines(b), wasm_bytes: readFileSync(wasm).length, aot_bytes: readFileSync(aot).length };
      modules.push(m);
      process.stderr.write(`${b.name}: ${m.wasm_bytes} bytes of wasm, ${m.aot_bytes} of AOT${log.trim() ? `\n  ${log.trim()}` : ''}\n`);
    }
    const manifest = {
      clang: versions.clang, rust_lld: versions.rustLld, wasm_cflags: wasmCflags, wasm_ldflags: wasmLdflags,
      wamrc, wamrc_version: wamrcVersion, wamrc_flags: wamrcFlags, modules,
    };
    writeFileSync(join(wasmBuild, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
    console.log(JSON.stringify(manifest, null, 1));
  },

  engine(pos) {
    const [e, name, n, w, rr] = pos;
    withPort((p) => p.command(`engine ${e} ${name} ${n} ${w ?? 1} ${rr ?? 5}`, 3_600_000));
  },

  engines(_pos, opt) {
    const engine = String(opt['engine'] ?? '');
    if (!(engines as readonly string[]).includes(engine)) throw new Error(`--engine ${engines.join('|')}`);
    const runs = Number(opt['runs'] ?? 5);
    const warmup = Number(opt['warmup'] ?? 1);
    const only = typeof opt['only'] === 'string' ? opt['only'].split(',') : null;
    const set = p4Benchmarks.filter((b) => !only || only.includes(b.name));
    const date = today();
    const nativeFile = join(resultsDir, `${date}-picocalc-p4.json`);
    const known = new Map<string, string>();
    if (existsSync(nativeFile))
      for (const x of (JSON.parse(readFileSync(nativeFile, 'utf8')) as { rows: P4Row[] }).rows)
        known.set(`${x.name}:${x.n}`, x.host_checksum);
    const manifest = checkModuleSizes(set.map((b) => b.name));
    const rows: Json[] = [];
    const raw: Json[] = [];
    let board: Json = {};
    withPort((p) => {
      board = Port.json(p.waitReady())[0]!;
      for (const b of set) {
        process.stderr.write(`${engine} ${b.name} n=${b.n} (warm-up ${warmup}, ${runs} runs) ...\n`);
        const lines = p.command(`engine ${engine} ${b.name} ${b.n} ${warmup} ${runs}`, 7_200_000);
        const err = lines.find((l) => l.startsWith('#ERR'));
        if (err) {
          process.stderr.write(`  ${err}\n`);
          rows.push({ name: b.name, n: b.n, error: err });
          continue;
        }
        const j = Port.json(lines)[0]!;
        raw.push(j);
        const hz = Number(board['measured_hz_core1']);
        const cycles = (j['cycles'] as number[]).map(Number);
        const ms = cycles.map((c) => (c / hz) * 1e3);
        const host = known.get(`${b.name}:${b.n}`) ?? hostChecksum(b);
        const checksum = String(j['checksum']);
        const row = {
          name: b.name, n: b.n, checksum, host_checksum: host,
          agree: toDecimal(checksum) === host && j['checksums_agree'] === true,
          median_cycles: median(cycles), median_ms: median(ms), min_ms: Math.min(...ms), max_ms: Math.max(...ms), cycles,
          module_bytes: j['module_bytes'], load_us: j['load_us'], instantiate_us: j['instantiate_us'],
          memory_base: j['memory_base'], memory_bytes: j['memory_bytes'], aot_code_bytes: j['aot_code_bytes'],
        };
        rows.push(row);
        process.stderr.write(`  ${row.median_ms.toFixed(1)} ms, checksum ${checksum} ${row.agree ? '= host' : `!= host ${host}`}\n`);
      }
    }, false);
    const res: Json = {
      date, engine, board, port: process.env['P4_PORT'] ?? 'by-id CH343',
      config: engineConfig[engine], modules: manifest,
      method:
        `each time is the median of ${runs} timed calls of bench_run(n) on core 1 after ${warmup} untimed warm-up ` +
        'call(s) on one instance (loaded and instantiated once per benchmark), measured with mcycle and converted to ms ' +
        'with the measured clock; interrupts stay enabled (the 1 kHz FreeRTOS tick).',
      rows, raw,
    };
    if (!opt['no-write']) {
      const jp = freshPath(typeof opt['out'] === 'string' ? opt['out'] : join(resultsDir, `${date}-picocalc-p4-${engine}.json`));
      writeFileSync(jp, `${JSON.stringify(res, null, 1)}\n`);
      process.stderr.write(`wrote ${relative(repoRoot, jp)}\n`);
    }
    if (!rows.every((x) => x['agree'] === true)) process.exitCode = 1;
  },

  'engines-report'(_pos, opt) {
    const date = typeof opt['date'] === 'string' ? opt['date'] : today();
    const nativeFile = typeof opt['native'] === 'string' ? opt['native'] : join(resultsDir, `${date}-picocalc-p4.json`);
    const native = JSON.parse(readFileSync(nativeFile, 'utf8')) as Json & { rows: P4Row[] };
    const per: Record<string, Json & { rows: Json[] }> = {};
    for (const e of engines) {
      const f = join(resultsDir, `${date}-picocalc-p4-${e}.json`);
      if (existsSync(f)) per[e] = JSON.parse(readFileSync(f, 'utf8'));
    }
    const es = engines.filter((e) => per[e]);
    const table: Json[] = native.rows.map((x) => {
      const row: Json = { name: x.name, n: x.n, native_ms: x.median_ms, checksum: x.checksum, native_agree: x.agree };
      for (const e of es) {
        const y = per[e]!.rows.find((r) => r['name'] === x.name && r['n'] === x.n);
        row[e] = y && !y['error'] ? { ms: y['median_ms'], ratio: Number(y['median_ms']) / x.median_ms, agree: y['agree'] } : { error: y?.['error'] ?? 'not run' };
      }
      return row;
    });
    const L: string[] = [];
    L.push(`# Wasm engines on the PicoCalc's ESP32-P4 (${date})`, '');
    L.push(
      'Times are medians in ms at the P4 n of `apps/wasm/bench/p4.ts`; in parentheses the ratio to native (lower is ' +
        'better). Every engine runs phase 0\'s `.wasm` modules (clang `--target=wasm32 -O2`, unchanged C), on core 1 at ' +
        '360 MHz; native is gcc -O2 with ESP-IDF\'s flags, from ' + `\`${relative(repoRoot, nativeFile)}\`.`,
      '',
    );
    L.push(`| benchmark | n | native ms | ${es.join(' | ')} | checksums |`);
    L.push(`|---|--:|--:|${es.map(() => '--:').join('|')}|:-:|`);
    for (const r of table) {
      const cells = es.map((e) => {
        const c = r[e] as Json;
        return c['error'] ? 'fails' : `${Number(c['ms']).toFixed(1)} (${Number(c['ratio']).toFixed(2)}×)`;
      });
      const agree = r['native_agree'] === true && es.every((e) => (r[e] as Json)['agree'] === true);
      L.push(`| ${r['name']} | ${r['n']} | ${Number(r['native_ms']).toFixed(1)} | ${cells.join(' | ')} | ${agree ? 'agree' : '**differ or missing**'} |`);
    }
    const geo: Json = {};
    for (const e of es) {
      const ratios = table.map((r) => r[e] as Json).filter((c) => !c['error']).map((c) => Number(c['ratio']));
      geo[e] = { geomean_ratio: geomean(ratios), benchmarks: ratios.length };
    }
    L.push(`| **geomean ratio** | | 1.00 | ${es.map((e) => `**${Number((geo[e] as Json)['geomean_ratio']).toFixed(2)}×** (${(geo[e] as Json)['benchmarks']})`).join(' | ')} | |`);
    L.push('', '## Configurations', '');
    L.push(`- **native:** ${native['compiler']}.`);
    for (const e of es) L.push(`- **${e}:** ${per[e]!['config']}`);
    const fw = ((es.length ? per[es[0]!]!['board'] : native['board']) as Json)['fw'] as Json;
    L.push(`- **Engines firmware:** ${fw['project']} ${fw['version']} (ELF sha256 ${fw['elf_sha256']}…), ESP-IDF ${fw['idf']}, built without the native benchmarks.`);
    const man = es.length ? (per[es[0]!]!['modules'] as Json | null) : null;
    if (man) L.push(`- **Modules:** ${man['clang']}, ${man['rust_lld']}; wamrc: \`${man['wamrc_version']}\`, \`${(man['wamrc_flags'] as string[]).join(' ')}\`.`);
    const calls = (e: string): string => {
      const j = (per[e]!['raw'] as Json[])[0] ?? {};
      return `${e} ${j['runs']} timed call(s) after ${j['warmup']} warm-up(s)`;
    };
    L.push(
      '- **Method:** each engine time is the median of its timed calls of bench_run(n) on core 1, on one instance ' +
        '(loaded and instantiated once per benchmark), measured with mcycle and converted to ms with the measured clock; ' +
        `interrupts stay enabled (the 1 kHz FreeRTOS tick). Calls: ${es.map(calls).join('; ')}; native ` +
        `${String(native['method']).match(/median of (\d+)/)?.[1] ?? '?'} timed calls after 1 warm-up.`,
    );
    L.push('');
    const md = L.join('\n');
    console.log(md);
    const out = freshPath(join(resultsDir, `${date}-picocalc-p4-engines.json`));
    writeFileSync(out, `${JSON.stringify({ date, native: relative(repoRoot, nativeFile), engines: es, table, geomean: geo }, null, 1)}\n`);
    writeFileSync(out.replace(/\.json$/, '.md'), md);
    process.stderr.write(`wrote ${relative(repoRoot, out)} and .md\n`);
  },

  sizes(_pos, opt) {
    if (opt['check']) {
      checkSizes();
      console.log(`${relative(repoRoot, sizesCmake)} agrees with apps/wasm/bench/p4.ts`);
      return;
    }
    writeFileSync(sizesCmake, sizesText());
    process.stdout.write(sizesText());
  },

  async 'ours-build'(_pos, opt) {
    const compileRv32Image = await loadCompiler();
    const only = typeof opt['only'] === 'string' ? opt['only'].split(',') : null;
    const set = p4Benchmarks.filter((b) => !only || only.includes(b.name));
    checkModuleSizes(set.map((b) => b.name));
    mkdirSync(oursBuild, { recursive: true });
    const images: Json[] = [];
    for (const b of set) {
      const wasm = readFileSync(join(wasmBuild, `${b.name}.wasm`));
      const t0 = performance.now();
      const out = compileRv32Image(new Uint8Array(wasm));
      const ms = performance.now() - t0;
      writeFileSync(join(oursBuild, `${b.name}.img`), out.image);
      const exp = out.meta.exports.findIndex((e) => e.name === 'bench_run' && e.kind === 'func');
      if (exp < 0) throw new Error(`${b.name}: no exported bench_run`);
      const m = {
        name: b.name, defines: p4Defines(b), wasm_bytes: wasm.length, image_bytes: out.image.length,
        code_bytes: out.assembled.bytes.length, compile_ms: Math.round(ms), bench_run: exp,
        memory: out.meta.mem, imports: out.meta.imports.length,
      };
      images.push(m);
      process.stderr.write(`${b.name}: ${m.code_bytes} bytes of code, image ${m.image_bytes} bytes, ${m.compile_ms} ms\n`);
    }
    const git = execFileSync('git', ['-C', repoRoot, 'describe', '--always', '--dirty'], { encoding: 'utf8' }).trim();
    const manifest = { compiler: `apps/wasm compileRv32Image (backend/rv32), ${git}`, images };
    writeFileSync(join(oursBuild, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  },

  ours(pos) {
    const [name, n, w, rr] = pos;
    const img = new Uint8Array(readFileSync(join(oursBuild, `${name}.img`)));
    withPort((p) => {
      p.command('w reset', 10_000);
      uploadImage(p, img);
      const r = wInst(p, []);
      if (r.kind !== 'ok') throw new Error(`instantiation: ${JSON.stringify(r)}`);
      p.command(`w bench ${r.id} bench_run ${n} ${w ?? 1} ${rr ?? 5}`, 3_600_000);
    });
  },

  'ours-suite'(_pos, opt) {
    const runs = Number(opt['runs'] ?? 5);
    const warmup = Number(opt['warmup'] ?? 1);
    const only = typeof opt['only'] === 'string' ? opt['only'].split(',') : null;
    const set = p4Benchmarks.filter((b) => !only || only.includes(b.name));
    const date = today();
    const manFile = join(oursBuild, 'manifest.json');
    if (!existsSync(manFile)) throw new Error('no build/ours/manifest.json: run p4.ts ours-build');
    const manifest = JSON.parse(readFileSync(manFile, 'utf8')) as Json & { images: Json[] };
    for (const b of set) {
      const m = manifest.images.find((x) => x['name'] === b.name);
      if (!m || JSON.stringify(m['defines']) !== JSON.stringify(p4Defines(b))) throw new Error(`build/ours/${b.name}.img is stale: rerun ours-build`);
    }
    const rows: Json[] = [];
    const raw: Json[] = [];
    let board: Json = {};
    withPort((p) => {
      board = Port.json(p.waitReady())[0]!;
      for (const b of set) {
        process.stderr.write(`ours ${b.name} n=${b.n} (warm-up ${warmup}, ${runs} runs) ...\n`);
        const img = new Uint8Array(readFileSync(join(oursBuild, `${b.name}.img`)));
        p.command('w reset', 10_000);
        const t0 = Date.now();
        uploadImage(p, img);
        const upload_ms = Date.now() - t0;
        const inst = wInst(p, []);
        if (inst.kind !== 'ok') {
          process.stderr.write(`  instantiation: ${JSON.stringify(inst)}\n`);
          rows.push({ name: b.name, n: b.n, error: JSON.stringify(inst) });
          continue;
        }
        const lines = p.command(`w bench ${inst.id} bench_run ${b.n} ${warmup} ${runs}`, 7_200_000);
        const err = lines.find((l) => l.startsWith('#ERR') || l.startsWith('#TRAP'));
        if (err) {
          process.stderr.write(`  ${err}\n`);
          rows.push({ name: b.name, n: b.n, error: err });
          continue;
        }
        const j = Port.json(lines)[0]!;
        raw.push(j);
        const hz = Number(board['measured_hz_core1']);
        const cycles = (j['cycles'] as number[]).map(Number);
        const ms = cycles.map((c) => (c / hz) * 1e3);
        const host = hostChecksum(b);
        const checksum = String(j['checksum']);
        const row = {
          name: b.name, n: b.n, checksum, host_checksum: host,
          agree: toDecimal(checksum) === host && j['checksums_agree'] === true,
          median_cycles: median(cycles), median_ms: median(ms), min_ms: Math.min(...ms), max_ms: Math.max(...ms), cycles,
          instret: (j['instret'] as number[]).map(Number), image_bytes: img.length, code_bytes: j['code_bytes'],
          upload_ms, instantiate_us: inst.us, memory_base: j['memory_base'], memory_pages: j['memory_pages'],
        };
        rows.push(row);
        process.stderr.write(`  ${row.median_ms.toFixed(1)} ms, checksum ${checksum} ${row.agree ? '= host' : `!= host ${host}`}\n`);
      }
    }, false);
    const res: Json = {
      date, engine: 'ours', board, port: process.env['P4_PORT'] ?? 'by-id CH343',
      config:
        'CTK-007\'s RV32 backend (apps/wasm/src/backend/rv32, compileRv32Image: bounds checks always on, RVC) on the ' +
        'firmware\'s runtime (wasmrt.c): code in a PSRAM arena behind an executable alias, contexts in SRAM, linear ' +
        'memory in a fixed-base MMU window over PSRAM, f64 helpers from the firmware\'s libgcc (ROM) and libm',
      sizes: Object.fromEntries(set.map((b) => [b.name, p4Defines(b)])),
      images: manifest,
      method:
        `each time is the median of ${runs} timed calls of bench_run(n) on core 1 after ${warmup} untimed warm-up ` +
        'call(s) on one instance (uploaded and instantiated once per benchmark, after w reset), measured with mcycle ' +
        'around ctkw_enter and converted to ms with the measured clock; interrupts stay enabled (the 1 kHz FreeRTOS tick).',
      rows, raw,
    };
    if (!opt['no-write']) {
      const jp = freshPath(typeof opt['out'] === 'string' ? opt['out'] : join(resultsDir, `${date}-picocalc-p4-ours-runs.json`));
      writeFileSync(jp, `${JSON.stringify(res, null, 1)}\n`);
      process.stderr.write(`wrote ${relative(repoRoot, jp)}\n`);
    }
    if (!rows.every((x) => x['agree'] === true)) process.exitCode = 1;
  },

  'ours-report'(_pos, opt) {
    const date = typeof opt['date'] === 'string' ? opt['date'] : today();
    const file = (k: string, d: string) => (typeof opt[k] === 'string' ? (opt[k] as string) : join(resultsDir, d));
    const nativeFile = file('native', `${date}-picocalc-p4.json`);
    const wamrFile = file('wamr', `${date}-picocalc-p4-wamr-aot.json`);
    const oursFile = file('ours', `${date}-picocalc-p4-ours-runs.json`);
    const native = JSON.parse(readFileSync(nativeFile, 'utf8')) as Json & { rows: P4Row[] };
    const wamr = JSON.parse(readFileSync(wamrFile, 'utf8')) as Json & { rows: Json[] };
    const ours = JSON.parse(readFileSync(oursFile, 'utf8')) as Json & { rows: Json[] };
    const hz = Number((ours['board'] as Json)['measured_hz_core1']);
    const cell = (y: Json | undefined, base: number) =>
      y && !y['error']
        ? { ms: Number(y['median_ms']), mcycles: Number(y['median_cycles']) / 1e6, ratio: Number(y['median_ms']) / base, agree: y['agree'] === true, checksum: y['checksum'] }
        : { error: String(y?.['error'] ?? 'not run') };
    const table = native.rows.map((x) => ({
      name: x.name, n: x.n, sizes: p4Defines(p4Benchmarks.find((b) => b.name === x.name)!),
      native: { ms: x.median_ms, mcycles: x.median_cycles / 1e6, agree: x.agree, checksum: x.checksum },
      wamr_aot: cell(wamr.rows.find((r) => r['name'] === x.name && r['n'] === x.n), x.median_ms),
      ours: cell(ours.rows.find((r) => r['name'] === x.name && r['n'] === x.n), x.median_ms),
      host_checksum: x.host_checksum,
    }));
    const ok = (c: Json) => !c['error'];
    const geo = (k: 'wamr_aot' | 'ours') => {
      const xs = table.filter((r) => ok(r[k]));
      return { geomean_ratio: geomean(xs.map((r) => Number((r[k] as Json)['ratio']))), benchmarks: xs.length };
    };
    const both = table.filter((r) => ok(r.wamr_aot) && ok(r.ours));
    const oursVsWamr = geomean(both.map((r) => Number((r.ours as Json)['ms']) / Number((r.wamr_aot as Json)['ms'])));
    const f1 = (v: unknown) => Number(v).toFixed(1);
    const L: string[] = [];
    L.push(`# Our RV32 backend on the PicoCalc's ESP32-P4, against native gcc and WAMR AOT (${date})`, '');
    L.push(
      'Times are medians in ms (and Mcycles at the measured ' + `${(hz / 1e6).toFixed(2)} MHz) of bench_run(n) at the P4 n and size of ` +
        '`apps/wasm/bench/p4.ts`; in parentheses the ratio to native (lower is better). WAMR AOT and ours run the same ' +
        '`.wasm` modules (clang `--target=wasm32 -O2` of the same C at the same `-D` sizes), both with bounds checks.',
      '',
    );
    L.push('| benchmark | n | size | native ms | native Mcyc | WAMR AOT ms | WAMR Mcyc | ours ms | ours Mcyc | ours / WAMR | checksum | all agree |');
    L.push('|---|--:|---|--:|--:|--:|--:|--:|--:|--:|---|:-:|');
    for (const r of table) {
      const w = r.wamr_aot as Json;
      const o = r.ours as Json;
      const c = (x: Json) => (ok(x) ? `${f1(x['ms'])} (${Number(x['ratio']).toFixed(2)}×)` : 'fails');
      const mc = (x: Json) => (ok(x) ? f1(x['mcycles']) : '—');
      const agree = r.native.agree && ok(w) && w['agree'] === true && ok(o) && o['agree'] === true;
      L.push(
        `| ${r.name} | ${r.n} | ${r.sizes.map((d) => d.slice(2)).join(' ') || '—'} | ${f1(r.native.ms)} | ${f1(r.native.mcycles)} | ${c(w)} | ${mc(w)} | ${c(o)} | ${mc(o)} | ${ok(w) && ok(o) ? (Number(o['ms']) / Number(w['ms'])).toFixed(2) : '—'} | \`${r.native.checksum}\` | ${agree ? 'yes' : '**no**'} |`,
      );
    }
    const gw = geo('wamr_aot');
    const go = geo('ours');
    L.push(`| **geomean** | | | 1.00 | | **${gw.geomean_ratio.toFixed(2)}×** (${gw.benchmarks}) | | **${go.geomean_ratio.toFixed(2)}×** (${go.benchmarks}) | | **${oursVsWamr.toFixed(2)}** (${both.length}) | | |`);
    L.push('', '## Configurations', '');
    L.push(`- **native:** ${native['compiler']}. From \`${relative(repoRoot, nativeFile)}\`.`);
    L.push(`- **WAMR AOT:** ${wamr['config']}. From \`${relative(repoRoot, wamrFile)}\`.`);
    L.push(`- **ours:** ${ours['config']}. From \`${relative(repoRoot, oursFile)}\`; images: ${(ours['images'] as Json)['compiler']}.`);
    const fw = (b: Json) => {
      const f = (b['board'] as Json)['fw'] as Json;
      return `${f['project']} ${f['version']} (ELF sha256 ${f['elf_sha256']}…)`;
    };
    L.push(`- **Firmware:** native: ${fw(native)}; WAMR AOT: ${fw(wamr)}; ours: ${fw(ours)}.`);
    L.push(`- **Method:** native: ${native['method']} WAMR AOT: ${wamr['method']} Ours: ${ours['method']}`);
    L.push('');
    const md = L.join('\n');
    console.log(md);
    const out = freshPath(join(resultsDir, `${date}-picocalc-p4-ours.json`));
    writeFileSync(
      out,
      `${JSON.stringify({ date, native: relative(repoRoot, nativeFile), wamr_aot: relative(repoRoot, wamrFile), ours: relative(repoRoot, oursFile), table, geomean: { wamr_aot: gw, ours: go, ours_over_wamr: { geomean: oursVsWamr, benchmarks: both.length } } }, null, 1)}\n`,
    );
    writeFileSync(out.replace(/\.json$/, '.md'), md);
    process.stderr.write(`wrote ${relative(repoRoot, out)} and .md\n`);
  },
};

const { pos, opt } = parseArgs(process.argv.slice(2));
const cmd = pos.shift();
if (!cmd || !commands[cmd]) {
  console.error(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n'));
  process.exit(2);
}
await commands[cmd](pos, opt);
