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
// Take the board lease first (gb-riscv32 tools/board-lock.sh acquire <role>); one process on the port at a time.
// $P4_PORT overrides the port.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nativeCflags, warnings } from '../../bench/build.ts';
import { type P4Benchmark, p4Benchmarks } from '../../bench/p4.ts';
import { Port } from './serial.ts';

const hostDir = dirname(fileURLToPath(import.meta.url));
const p4Dir = resolve(hostDir, '..');
const benchDir = resolve(p4Dir, '..', 'bench');
const repoRoot = resolve(p4Dir, '..', '..', '..');
const hostBuild = join(p4Dir, 'build', 'host');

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
  execFileSync('clang', [...nativeCflags, ...warnings, '-o', so, join(benchDir, 'src', `${b.name}.c`)]);
  const args = [so, String(b.n), '--runs', '1', '--warmup', '0', '--name', b.name, '--engine', 'host-native'];
  if (b.result === 'i64') args.push('--result', 'i64');
  const out = JSON.parse(execFileSync(driver, args, { encoding: 'utf8' })) as { checksum: string };
  return out.checksum;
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
  const dir = join(benchDir, 'results');
  let p = join(dir, `${date}-picocalc-p4.json`);
  for (let k = 2; existsSync(p); k++) p = join(dir, `${date}-picocalc-p4-${k}.json`);
  return p;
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
const commands: Record<string, (pos: string[], opt: Record<string, string | true>) => void> = {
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
    const runs = Number(opt['runs'] ?? 5);
    const warmup = Number(opt['warmup'] ?? 1);
    const only = typeof opt['only'] === 'string' ? opt['only'].split(',') : null;
    const set = p4Benchmarks.filter((b) => !only || only.includes(b.name));
    const now = new Date(); // the local date, as phase 0's results files
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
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
      host_checksums: 'clang -O2 with phase 0\'s native flags (apps/wasm/bench/build.ts) on the host, the same n',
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
};

const { pos, opt } = parseArgs(process.argv.slice(2));
const cmd = pos.shift();
if (!cmd || !commands[cmd]) {
  console.error(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n'));
  process.exit(2);
}
commands[cmd](pos, opt);
