// 30-rv32-gap3.ts — CTK-014 gap 3: our RV32 backend against clang -O2's own riscv32 code, on packages/rv32's P4 cycle
// model. The 13 kernels of apps/wasm/bench/src at the P4 sizes (bench/p4.ts `defines`), n = max(1, round(P4 n / D)),
// D = 8 as CTK-008's model table, three engines:
//   a  clang -O2 --target=riscv32 -march=rv32imafc -mabi=ilp32f (-nostdlib -fno-math-errno), linked by rust-lld
//      (-flavor gnu, an ld.lld) with .text at 0x4b000000 and .rodata/.data/.bss at 0x48000400, the f64/i64 helpers
//      resolved to the helper library's addresses (--defsym); loaded from the ELF's PT_LOAD segments
//   b  clang -O2 --target=wasm32 (p4.ts wasm-build's flags: -nostdlib, rust-lld -flavor wasm --no-entry
//      --export=bench_run) → compileRv32Image (the default build)
//   c  ctk-c (apps/c, freestanding, as CTK-008 scripts/20-bench-images.ts) → compileRv32Image
// Every engine runs on a packages/rv32 Machine + CycleModel(P4_V1) with the board map of CTK-007 scripts/81: code in
// PSRAM at 0x4b000000, C data in PSRAM at 0x48000000 + 1024 (wasm-ld's global base; for b/c the linear memory), the
// native stack in SRAM (0x4ff40000 + 256 KiB, sp = 0x4ff7fff0 at entry), the helper library at 0x40800000 (flash), and
// the f64 helpers replaced by hooks at the board's measured cost (rom-f64.ts, CTK-007 various/r4-model/
// rom-f64-cycles.json), so both sides pay the same per f64 operation. One warm-up call at n = 1 (when n > 1), then the
// measured call at n. Opt-in variants of (a) (--engines):
//   a-psram   a with its stack in PSRAM above .bss (where clang's wasm keeps its shadow stack): placement check
//   a-unroll  a with the wasm32 target's unrolling preferences given by hand (-mllvm -unroll-runtime
//             -unroll-allow-partial -unroll-partial-threshold=30; WebAssemblyTTIImpl sets Partial, Runtime and
//             PartialThreshold 30, the generic RISC-V target none of them)
//   a-tune    a with -mtune=sifive-7-series: an in-order core's scheduling model and RISC-V's own unrolling policy
//             (TuneNoDefaultUnroll: partial and runtime unrolling of small loops without calls)
//   a-nobuiltin  a with -fno-builtin: no loop becomes a call of bench.h's byte-wise memcpy/memset (fannkuch's 36-byte
//             copy is a memcpy call on riscv32, above its 8-store inline limit, and inline code on wasm32)
//   a-best    a-tune and a-nobuiltin together: one clang configuration tuned for an in-order core, without the calls
//
//   node --conditions=ctk-source --stack-size=4000 30-rv32-gap3.ts --out FILE.json [--build DIR] [--div 8]
//        [--only a,b] [--engines a,b,c] [--jobs 3]
//   node --conditions=ctk-source --stack-size=4000 30-rv32-gap3.ts --prof NAME --engine ENGINE [--build DIR]
//        [--top K] [--min-frac F]       a per-pc cycle profile of the measured call: the hottest functions as listings
//                                        with cycles and executions per instruction (no warm-up difference: same run)
// --build DIR holds the objects, ELFs, modules and images (default $TMPDIR/ctk014-rv32); the run modes rebuild nothing
// that is already there unless --rebuild. Output: per benchmark and engine, cycles, instret, the model's event counts
// and cycles per class (EV), cache and predictor counters, the Machine's instruction mix, the checksum. Nothing is timed
// (`host_s`, a worker's wall time on the host, is progress information only).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CycleModel, Machine, P4_V1, RETURN_ADDRESS, disasm } from '@go-go-golems/rv32';
import { compile } from '../../../../../../apps/c/src/index.ts';
import { fileResolver } from '../../../../../../apps/c/src/resolve.ts';
import { p4Benchmarks, p4Defines } from '../../../../../../apps/wasm/bench/p4.ts';
import { findRustLld, warnings, wasmCflags, wasmLdflags } from '../../../../../../apps/wasm/bench/build.ts';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';
import { EmuRuntime, P4_LAYOUT } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';
import type { EmuLayout } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';
import { HELPERS_LIB } from '../../../../../../apps/wasm/src/backend/rv32/helpers-lib.ts';
import { fromBase64 } from '../../../../../../apps/wasm/src/backend/rv32/module.ts';
import { stubF64Helpers } from '../../../../../../apps/wasm/src/backend/rv32/rom-f64.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../../../../..');
const romF64File = join(root, 'ttmp/2026/12/05/CTK-007--apps-wasm-an-rv32-backend-for-the-esp32-p4-after-the-x86-64-backend/various/r4-model/rom-f64-cycles.json');
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const div = Number(opt('--div', '8'));
const only = opt('--only', '').split(',').filter(Boolean);
const engines = (argv.includes('--prof') ? opt('--engine', 'a') : opt('--engines', 'a,b,c')).split(',').filter(Boolean);
const jobs = Number(opt('--jobs', '3'));
const buildDir = resolve(opt('--build', join(tmpdir(), 'ctk014-rv32')));
const rebuild = argv.includes('--rebuild');

/** the board map of CTK-007 scripts/81 (code and memories in PSRAM, stack and contexts in SRAM) */
const BOARD_LAYOUT: EmuLayout = { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000], mems: [0x48000000, 0x4b000000] };
const TEXT_AT = 0x4b000000;
/** wasm-ld's global base: the C data of a clang module starts at linear-memory offset 1024 */
const DATA_AT = 0x48000000 + 1024;
/** EmuRuntime.call's sp for a call of one or two argument/result words */
const SP = BOARD_LAYOUT.stack[0] + BOARD_LAYOUT.stack[1] - 16;

export const nativeFlags = ['--target=riscv32', '-march=rv32imafc', '-mabi=ilp32f', '-O2', '-nostdlib', '-fno-math-errno'];
/** the native engines: extra clang flags, the build directory, and where the stack is */
const NATIVE: Record<string, { flags: string[]; dir: string; psramStack?: boolean }> = {
  a: { flags: [], dir: 'a' },
  'a-psram': { flags: [], dir: 'a', psramStack: true },
  'a-unroll': { flags: ['-mllvm', '-unroll-runtime', '-mllvm', '-unroll-allow-partial', '-mllvm', '-unroll-partial-threshold=30'], dir: 'a-unroll' },
  'a-tune': { flags: ['-mtune=sifive-7-series'], dir: 'a-tune' },
  'a-nobuiltin': { flags: ['-fno-builtin'], dir: 'a-nobuiltin' },
  'a-best': { flags: ['-mtune=sifive-7-series', '-fno-builtin'], dir: 'a-best' },
};
const linkerScript = `ENTRY(bench_run)
SECTIONS
{
  . = 0x${TEXT_AT.toString(16)};
  .text : { *(.text .text.*) }
  . = 0x${DATA_AT.toString(16)};
  .rodata : { *(.srodata .srodata.* .rodata .rodata.*) }
  .data : { *(.sdata .sdata.* .data .data.*) }
  .bss : { *(.sbss .sbss.* .bss .bss.* COMMON) }
}
`;

// ------------------------------------------------------------------ ELF32 (just what loading needs)
interface Elf {
  segs: { vaddr: number; filesz: number; memsz: number; flags: number; bytes: Uint8Array }[];
  syms: { name: string; value: number; size: number; type: number }[];
  entry: number;
}
function readElf(bytes: Uint8Array): Elf {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0) !== 0x7f454c46 || bytes[4] !== 1 || bytes[5] !== 1 || dv.getUint16(18, true) !== 243) throw new Error('not an ELF32 LE RISC-V file');
  const entry = dv.getUint32(24, true);
  const phoff = dv.getUint32(28, true), shoff = dv.getUint32(32, true);
  const phentsize = dv.getUint16(42, true), phnum = dv.getUint16(44, true), shentsize = dv.getUint16(46, true), shnum = dv.getUint16(48, true);
  const segs: Elf['segs'] = [];
  for (let i = 0; i < phnum; i++) {
    const o = phoff + i * phentsize;
    if (dv.getUint32(o, true) !== 1) continue; // PT_LOAD
    const off = dv.getUint32(o + 4, true), vaddr = dv.getUint32(o + 8, true), filesz = dv.getUint32(o + 16, true), memsz = dv.getUint32(o + 20, true), flags = dv.getUint32(o + 24, true);
    segs.push({ vaddr, filesz, memsz, flags, bytes: bytes.subarray(off, off + filesz) });
  }
  const sh = (i: number) => {
    const o = shoff + i * shentsize;
    return { type: dv.getUint32(o + 4, true), offset: dv.getUint32(o + 16, true), size: dv.getUint32(o + 20, true), link: dv.getUint32(o + 24, true) };
  };
  const syms: Elf['syms'] = [];
  for (let i = 0; i < shnum; i++) {
    const s = sh(i);
    if (s.type !== 2) continue; // SHT_SYMTAB
    const str = sh(s.link);
    for (let o = s.offset; o < s.offset + s.size; o += 16) {
      const nameOff = dv.getUint32(o, true);
      let e = str.offset + nameOff;
      while (bytes[e]) e++;
      const name = new TextDecoder().decode(bytes.subarray(str.offset + nameOff, e));
      syms.push({ name, value: dv.getUint32(o + 4, true), size: dv.getUint32(o + 8, true), type: bytes[o + 12]! & 15 });
    }
  }
  return { segs, syms, entry };
}

// ------------------------------------------------------------------ builds
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const paths = (name: string, dir = 'a') => ({
  obj: join(buildDir, dir, `${name}.o`), elf: join(buildDir, dir, `${name}.elf`),
  bwasm: join(buildDir, 'b', `${name}.wasm`), bimg: join(buildDir, 'b', `${name}.img`), bsym: join(buildDir, 'b', `${name}.sym.json`),
  cwasm: join(buildDir, 'c', `${name}.wasm`), cimg: join(buildDir, 'c', `${name}.img`), csym: join(buildDir, 'c', `${name}.sym.json`),
});
function saveImage(wasm: Uint8Array, img: string, sym: string): void {
  const out = compileRv32Image(wasm);
  writeFileSync(img, out.image);
  const a = out.assembled;
  // the code bytes and symbols, for listings (offsets from the image's code start)
  writeFileSync(sym, `${JSON.stringify({ base: a.base, text: a.text, symbols: [...a.symbols], code: Buffer.from(a.bytes).toString('base64') })}\n`);
}
function build(name: string): void {
  const b = p4Benchmarks.find(x => x.name === name)!;
  const src = join(root, 'apps/wasm/bench/src', `${name}.c`);
  const p = paths(name);
  for (const d of ['b', 'c']) mkdirSync(join(buildDir, d), { recursive: true });
  const lld = findRustLld();
  for (const v of new Set(engines.filter(e => NATIVE[e]).map(e => NATIVE[e]!))) {
    const q = paths(name, v.dir);
    if (!rebuild && existsSync(q.elf)) continue;
    mkdirSync(join(buildDir, v.dir), { recursive: true });
    sh('clang', [...nativeFlags, ...v.flags, ...warnings, ...p4Defines(b), '-c', src, '-o', q.obj]);
    const ld = join(buildDir, v.dir, 'link.ld');
    writeFileSync(ld, linkerScript);
    const defsyms = Object.entries(HELPERS_LIB.symbols).map(([s, at]) => `--defsym=${s}=0x${(at >>> 0).toString(16)}`);
    sh(lld, ['-flavor', 'gnu', '-T', ld, ...defsyms, '-o', q.elf, q.obj]);
  }
  if (rebuild || !existsSync(p.bimg)) {
    const obj = join(buildDir, 'b', `${name}.wasm.o`);
    sh('clang', [...wasmCflags, ...warnings, ...p4Defines(b), '-c', src, '-o', obj]);
    sh(lld, [...wasmLdflags, '-o', p.bwasm, obj]);
    saveImage(new Uint8Array(readFileSync(p.bwasm)), p.bimg, p.bsym);
  }
  if (rebuild || !existsSync(p.cimg)) {
    const defines = Object.fromEntries(Object.entries(b.defines ?? {}).map(([k, v]) => [k, String(v)]));
    const r = compile(readFileSync(src, 'utf8'), src, { resolve: fileResolver([]), defines, opt: 1 });
    writeFileSync(p.cwasm, r.bytes);
    saveImage(r.bytes, p.cimg, p.csym);
  }
}

// ------------------------------------------------------------------ one engine on the model
interface Setup {
  cm: CycleModel;
  m: Machine;
  /** call bench_run(n): the result as a bigint (an i64 result is a0 | a1 << 32) */
  call: (n: number) => bigint;
  /** code bytes, the address they run at, and the function symbols (absolute) */
  code: Uint8Array;
  codeAt: number;
  funcs: [string, number][];
  codeBytes: number;
}
function romCycles(): Record<string, number> {
  return (JSON.parse(readFileSync(romF64File, 'utf8')) as { cycles: Record<string, number> }).cycles;
}
function setupNative(name: string, engine: string): Setup {
  const v = NATIVE[engine]!, stackInPsram = v.psramStack ?? false;
  const elf = readElf(new Uint8Array(readFileSync(paths(name, v.dir).elf)));
  const m = new Machine({ checks: false });
  const lib = new Uint8Array(HELPERS_LIB.size);
  lib.set(fromBase64(HELPERS_LIB.bytes));
  m.map('helpers', HELPERS_LIB.base, lib, 'rwx');
  let text: Elf['segs'][number] | undefined, dataEnd = DATA_AT;
  for (const [i, s] of elf.segs.entries()) {
    if (!s.memsz) continue;
    const init = new Uint8Array(s.memsz);
    init.set(s.bytes);
    const x = (s.flags & 1) !== 0;
    m.map(`seg${i}`, s.vaddr, init, x ? 'rx' : 'rw');
    if (x) text = s;
    else dataEnd = Math.max(dataEnd, s.vaddr + s.memsz);
  }
  if (!text || text.vaddr !== TEXT_AT) throw new Error(`${name}: no text segment at 0x${TEXT_AT.toString(16)}`);
  let sp = SP;
  if (stackInPsram) {
    // as clang's wasm shadow stack: 64 KiB above the data, growing down
    const lo = Math.ceil(dataEnd / 16) * 16;
    m.map('stack', lo, 65536, 'rw');
    sp = lo + 65536 - 16;
  } else m.map('stack', BOARD_LAYOUT.stack[0], BOARD_LAYOUT.stack[1], 'rw');
  const cm = new CycleModel(m, P4_V1);
  stubF64Helpers(cm, romCycles());
  const entry = elf.syms.find(s => s.name === 'bench_run')!.value;
  const b = p4Benchmarks.find(x => x.name === name)!;
  const funcs = elf.syms.filter(s => s.type === 2).map(s => [s.name, s.value] as [string, number]);
  return {
    cm, m, code: text.bytes, codeAt: text.vaddr, funcs, codeBytes: text.filesz,
    call: (n: number) => {
      const r = cm.call(entry, [n], { sp, limit: 6e9 });
      if (r.reason !== 'return') throw new Error(`${name}: stopped (${r.reason})`);
      if (m.x[2]! >>> 0 !== sp) throw new Error(`${name}: sp 0x${(m.x[2]! >>> 0).toString(16)} after the call`);
      return b.result === 'i64' ? (BigInt(m.x[11]! >>> 0) << 32n) | BigInt(m.x[10]! >>> 0) : BigInt(m.x[10]! >>> 0);
    },
  };
}
function setupOurs(name: string, engine: 'b' | 'c'): Setup {
  const p = paths(name);
  const image = new Uint8Array(readFileSync(engine === 'b' ? p.bimg : p.cimg));
  const sym = JSON.parse(readFileSync(engine === 'b' ? p.bsym : p.csym, 'utf8')) as { base: number; text: number; symbols: [string, number][]; code: string };
  const rt = new EmuRuntime({ checks: false, layout: BOARD_LAYOUT });
  rt.stepLimit = 6e9;
  const cm = new CycleModel(rt.m, P4_V1);
  stubF64Helpers(cm, romCycles());
  rt.exec = l => cm.run(l);
  const inst = rt.instantiate(image, () => undefined);
  const run = inst.exports.get('bench_run');
  if (!run || run.kind !== 'func') throw new Error(`${name}: no bench_run`);
  const at = inst.image.base;
  return {
    cm, m: rt.m, code: new Uint8Array(Buffer.from(sym.code, 'base64')), codeAt: at,
    funcs: sym.symbols.map(([s, v]) => [s, v - sym.base + at] as [string, number]), codeBytes: sym.text,
    call: (n: number) => rt.call(run.value, [BigInt(n)])[0]!,
  };
}
const setup = (name: string, engine: string): Setup => (NATIVE[engine] ? setupNative(name, engine) : setupOurs(name, engine as 'b' | 'c'));

interface Row {
  name: string;
  engine: string;
  n: number;
  checksum: string;
  cycles: number;
  instret: number;
  code_bytes: number;
  l1d_misses: number;
  l2_misses: number;
  cond_branches: number;
  mispredicts: number;
  /** events per model class (EV), the nonzero ones */
  ev: Record<string, number>;
  /** cycles per model class, the nonzero ones */
  cyc: Record<string, number>;
  /** the Machine's instruction mix of the measured call (loads, stores, branches, taken, jumps, calls, c16, muldiv, hooks) */
  mix: Record<string, number>;
  host_s: number;
}
function runOne(name: string, engine: string): Row {
  const b = p4Benchmarks.find(x => x.name === name)!;
  const n = Math.max(1, Math.round(b.n / div));
  const s = setup(name, engine);
  const t0 = Date.now();
  if (n > 1) s.call(1);
  const c0 = s.cm.counters(), m0 = { ...s.m.counters };
  const res = s.call(n);
  const c1 = s.cm.counters(), m1 = { ...s.m.counters };
  const checksum = b.result === 'i64' ? `0x${res.toString(16).padStart(16, '0')}` : `0x${(res & 0xffffffffn).toString(16).padStart(8, '0')}`;
  const nz = (o1: Record<string, number>, o0: Record<string, number>) =>
    Object.fromEntries(Object.keys(o1).map(k => [k, Math.round((o1[k]! - o0[k]!) * 1000) / 1000]).filter(([, v]) => v));
  return {
    name, engine, n, checksum, cycles: Math.round(c1.cycles - c0.cycles), instret: c1.instret - c0.instret, code_bytes: s.codeBytes,
    l1d_misses: c1.l1d.misses - c0.l1d.misses, l2_misses: c1.l2.misses - c0.l2.misses,
    cond_branches: c1.condBranches - c0.condBranches, mispredicts: c1.mispredicts - c0.mispredicts,
    ev: nz(c1.ev, c0.ev), cyc: nz(c1.cyc, c0.cyc), mix: nz(m1 as unknown as Record<string, number>, m0 as unknown as Record<string, number>),
    host_s: (Date.now() - t0) / 1e3,
  };
}

// ------------------------------------------------------------------ profile: cycles per pc of the measured call
function profile(name: string, engine: string): void {
  const b = p4Benchmarks.find(x => x.name === name)!;
  const n = Math.max(1, Math.round(b.n / div));
  const s = setup(name, engine);
  if (n > 1) s.call(1);
  const cyc = new Float64Array(s.code.length), cnt = new Float64Array(s.code.length);
  let outside = 0, total = 0;
  const cm = s.cm, m = s.m;
  // the model's run loop, attributing each step's cycles to its pc (hooks and helpers: `outside`)
  cm.run = (limit = Infinity) => {
    m.stopped = null;
    for (let k = 0; ; k++) {
      if (m.pc === RETURN_ADDRESS) return (m.stopped = 'return');
      if (k >= limit) return (m.stopped = 'limit');
      const pc = m.pc, c0 = cm.cycles;
      cm.step();
      const d = cm.cycles - c0, off = pc - s.codeAt;
      total += d;
      if (off >= 0 && off < s.code.length) {
        cyc[off] += d;
        cnt[off]++;
      } else outside += d;
      if (m.stopped !== null) return m.stopped;
    }
  };
  s.call(n);
  const top = Number(opt('--top', '3')), minFrac = Number(opt('--min-frac', '0.002'));
  const funcs = [...s.funcs].filter(([, v]) => v >= s.codeAt && v < s.codeAt + s.code.length).sort((p, q) => p[1] - q[1]);
  const ranges = funcs.map(([f, v], k) => {
    const from = v - s.codeAt, to = k + 1 < funcs.length ? funcs[k + 1]![1] - s.codeAt : s.code.length;
    let c = 0;
    for (let o = from; o < to; o++) c += cyc[o]!;
    return { f, from, to, c };
  }).sort((p, q) => q.c - p.c);
  console.log(`# ${name} engine ${engine}, n = ${n}: ${total.toFixed(0)} cycles; outside the code (helper hooks, runtime): ${outside.toFixed(0)} (${((100 * outside) / total).toFixed(1)} %)`);
  for (const r of ranges.slice(0, top)) {
    console.log(`\n## ${r.f}: ${r.c.toFixed(0)} cycles (${((100 * r.c) / total).toFixed(1)} %)`);
    console.log('      cycles        execs  cyc/exec  instruction');
    for (const line of disasm(s.code, s.codeAt, { from: r.from, to: r.to })) {
      const off = parseInt(line, 16) - s.codeAt;
      if (cyc[off]! < minFrac * total) continue;
      console.log(`${cyc[off]!.toFixed(0).padStart(12)} ${cnt[off]!.toFixed(0).padStart(12)} ${(cyc[off]! / cnt[off]!).toFixed(2).padStart(9)}  ${line}`);
    }
  }
}

// ------------------------------------------------------------------ main
const worker = opt('--worker', '');
const prof = opt('--prof', '');
if (worker) {
  process.stdout.write(`${JSON.stringify(runOne(worker, opt('--engine', 'a')))}\n`);
} else if (prof) {
  build(prof);
  profile(prof, opt('--engine', 'a'));
} else {
  const outFile = opt('--out', '');
  if (!outFile) throw new Error('--out FILE.json');
  const names = p4Benchmarks.map(b => b.name).filter(x => !only.length || only.includes(x));
  for (const name of names) {
    build(name);
    process.stderr.write(`built ${name}\n`);
  }
  // the longest first, so the workers finish together
  const order = ['sieve', 'binary_trees', 'matmul', 'quicksort', 'fannkuch', 'mandelbrot', 'jacobi2d'];
  const rank = (x: string) => (order.indexOf(x) < 0 ? 99 : order.indexOf(x));
  const queue = names.flatMap(name => engines.map(e => [name, e] as const)).sort((p, q) => rank(p[0]) - rank(q[0]));
  const rows: Row[] = [];
  const one = (): Promise<void> => {
    const job = queue.shift();
    if (!job) return Promise.resolve();
    const [name, engine] = job;
    return new Promise<void>((res, rej) => {
      const p = spawn(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', fileURLToPath(import.meta.url), '--worker', name, '--engine', engine, '--div', String(div), '--build', buildDir], {
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      let s = '';
      p.stdout.on('data', d => (s += d));
      p.on('close', code => {
        if (code !== 0) return rej(new Error(`${name} ${engine}: worker exited with ${code}`));
        const r = JSON.parse(s) as Row;
        rows.push(r);
        process.stderr.write(`${name} ${engine}: ${(r.cycles / 1e6).toFixed(2)} Mcycles, ${(r.instret / 1e6).toFixed(2)} Minstret, ${r.checksum}, ${r.host_s.toFixed(0)} s\n`);
        res();
      });
    }).then(one);
  };
  await Promise.all(Array.from({ length: jobs }, one));
  const canon = p4Benchmarks.map(b => b.name);
  rows.sort((p, q) => canon.indexOf(p.name) - canon.indexOf(q.name) || engines.indexOf(p.engine) - engines.indexOf(q.engine));
  let bad = false;
  // the gate: every engine's checksum equals (b)'s (or, without b, the first engine's)
  for (const name of names) {
    const mine = rows.filter(x => x.name === name), ref = mine.find(r => r.engine === 'b') ?? mine[0];
    for (const r of mine) {
      if (ref && r.checksum !== ref.checksum) {
        bad = true;
        process.stderr.write(`CHECKSUM ${name} ${r.engine}: ${r.checksum} against ${ref.engine} ${ref.checksum}\n`);
      }
    }
  }
  const meta = {
    div, engines, layout: BOARD_LAYOUT, text_at: TEXT_AT, data_at: DATA_AT, sp: SP,
    native_cflags: [...nativeFlags, ...warnings], native_variants: NATIVE, wasm_cflags: [...wasmCflags, ...warnings], wasm_ldflags: wasmLdflags,
    linker: `${findRustLld()} -flavor gnu -T link.ld --defsym=<helper>=<helper library address>`, linker_script: linkerScript,
    clang: sh('clang', ['--version']).split('\n')[0], rust_lld: sh(findRustLld(), ['-flavor', 'gnu', '--version']).trim(),
    rom_f64: JSON.parse(readFileSync(romF64File, 'utf8')).cycles, checksums_agree: !bad,
  };
  writeFileSync(resolve(outFile), `${JSON.stringify({ meta, rows }, null, 1)}\n`);
  if (bad) process.exitCode = 1;
}
