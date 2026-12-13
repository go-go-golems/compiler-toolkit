// cli.ts — `ctk-c a.c b.c … -o prog.wasm`: the files are compiled and linked with the C library (wasi-libc, libc/) into one
// module, a WASI command when one of them defines `main`; -nostdlib makes a freestanding module instead (undefined
// functions are imports from `env`, `main` is exported). A flag for each stage prints it instead (of the first file):
//
//   -E          the preprocessed text            --tokens   the tokens after preprocessing
//   --ast       the syntax tree (JSON)           --typed    the typed tree (JSON, abridged)
//   --mid       the program in mid (lower/lower.ts), each function as the toolkit prints it
//   --trace     the same, each value with the C line it came from
//   --run       run the program on mid's interpreter (apps/wasm's; WASI, or with -nostdlib the test host: putchar,
//               puts, print_*), print its output and exit with its exit code; arguments after `--` go to the program
//   --engine E  what --run runs a WASI command on: interp (default), native (ctk-backend's native backend from mid and
//               ctk-run's native WASI host, built with cc into packages/run/out/wasi), or rv32emu (ctk-backend's RV32
//               backend from mid, on packages/rv32's emulator)
//   --dir DIR   with --run: the program's file system is DIR (its "/"; nothing outside it can be named). Without it,
//               the program gets an empty one that is gone after the run (in memory, or a temporary directory)
//
// Otherwise the program is written as a Wasm binary (mid through ctk-backend's structurizer) to -o FILE, or a.c's
// name with .wasm.
//
//   -o FILE  -I DIR  -D NAME[=VALUE]  -U NAME  -O0 (no optimization) | -O1 | -O2 | -O3 | -Os (mid's optimizer, the default)  -fno-specialize  -fwrapv  -fwrapv-pointer  --check  --stack-size N
//   -fgc-roots[=F,G]  keep the values live across calls that may reach F or G (any call, without names) in the frame,
//                     for a conservative GC that scans the shadow stack (MicroPython's gc_collect)
//   -nostdlib
//   --time-passes    print each pass's and stage's time to stderr (tk.instruments.time)
//   --verify-each    check the IR (verifySSA, verifyMid) after every pass that changed it, naming the one that broke it
//   CTK_OPT_SKIP=gvn,licm, CTK_OPT_FUNCS=lo-hi, CTK_OPT_FUEL=n in the environment bisect a miscompile (optimizerBisection)
//
// Profiling (CTK-028): -fprofile[=calls|blocks|time] adds counters to the program after the optimizer (mid's
// profileMid: calls per function; with blocks, per basic block too, mapped to C lines; with time, inclusive and self
// time per function from an imported clock). With --run, on any engine, the counters are read at the end of the run
// and written as JSON to -fprofile-out FILE (default PROGRAM.profile.json), and the hottest functions, blocks and lines
// are printed on stderr. Without --run, the module is written as usual and the counters' layout beside it
// (FILE.wasm.profile-layout.json), for a host to read them (the counters' bytes at `base`; mid's readProfile).

import { spawnSync } from 'node:child_process';
import { existsSync, fstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileResolver } from './front/resolve.ts';
import { wasiLibc } from '../libc/library.ts';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import { loadDir, saveDir } from './run/memdir.ts';
import type { WasiOptions } from '@go-go-golems/ctk-run/wasi';
import { runRv32Emu } from './run/rv32emu.ts';
import { buildWasiHost, compileNative } from '@go-go-golems/ctk-run/native';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compileProgram, optimizerBisection, preprocessOnly, CError } from './index.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Instrument } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import type { CompileOptions } from './index.ts';
import { decodeSource, preprocess } from './front/pp.ts';
import { run } from './run/test-host.ts';
import { typeStr } from './sema/types.ts';
import { profileText, readProfile } from '@go-go-golems/ctk-mid';
import type { Profile } from '@go-go-golems/ctk-mid';

function main(argv0: string[]): number {
  let argv = argv0;
  const opts: CompileOptions = {};
  const instruments: Instrument[] = optimizerBisection(process.env);
  let timer: ReturnType<typeof tk.instruments.time> | null = null;
  const dirs: string[] = [];
  const defines: Record<string, string> = {};
  const undefs: string[] = [];
  let out: string | null = null;
  let mode = 'compile';
  let nostdlib = false;
  let engine = 'interp';
  let dir: string | null = null;
  let profileOut: string | null = null;
  const files: string[] = [];
  const dash = argv.indexOf('--');
  const progArgs = dash >= 0 ? argv.slice(dash + 1) : [];
  if (dash >= 0) argv = argv.slice(0, dash);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = (flag: string) => (a.length > flag.length ? a.slice(flag.length) : argv[++i]);
    if (a === '-o') out = argv[++i];
    else if (a.startsWith('-I')) dirs.push(val('-I'));
    else if (a.startsWith('-D')) {
      const d = val('-D');
      const eq = d.indexOf('=');
      if (eq < 0) defines[d] = '1';
      else defines[d.slice(0, eq)] = d.slice(eq + 1);
    } else if (a.startsWith('-U')) undefs.push(val('-U'));
    else if (a === '-O0') opts.optimize = false;
    else if (/^-O[123s]$/.test(a)) opts.optimize = true;
    else if (a === '--check') opts.check = true;
    else if (a === '-fwrapv') opts.wrapv = true;
    else if (a === '-fno-specialize') opts.specialize = false;
    else if (a === '-fwrapv-pointer') opts.wrapvPointer = true;
    else if (a === '-fgc-roots') opts.gcRoots = true;
    else if (a.startsWith('-fgc-roots=')) opts.gcRoots = a.slice('-fgc-roots='.length).split(',').filter(Boolean);
    else if (a === '--stack-size') opts.stackSize = Number(argv[++i]);
    else if (a === '-fprofile' || a === '-fprofile=calls') opts.profile = 'calls';
    else if (a === '-fprofile=blocks' || a === '-fprofile=time') opts.profile = a.slice(10) as 'blocks' | 'time';
    else if (a === '-fprofile-out') profileOut = argv[++i];
    else if (a === '-nostdlib') nostdlib = true;
    else if (a === '--time-passes') instruments.push((timer = tk.instruments.time()));
    else if (a === '--verify-each') instruments.push(tk.instruments.verify(tk.seq(tk.std.verifySSA, verifyMid)));
    else if (a === '--engine') engine = argv[++i];
    else if (a === '--dir') dir = resolvePath(argv[++i]);
    else if (['-E', '--tokens', '--ast', '--typed', '--mid', '--trace', '--run'].includes(a)) mode = a.replace(/^-+/, '');
    else if (a === '-h' || a === '--help') {
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n'));
      return 0;
    } else if (a.startsWith('-')) {
      console.error(`ctk-c: unknown option ${a}`);
      return 2;
    } else files.push(a);
  }
  if (!files.length) {
    console.error('usage: ctk-c file.c… [-o file.wasm] [-nostdlib] [-E|--tokens|--ast|--typed|--mid|--trace|--run] (ctk-c --help)');
    return 2;
  }
  // hosted: wasi-libc (libc/library.ts), its headers after the -I directories; -nostdlib: the freestanding headers only
  const lib = nostdlib ? null : wasiLibc();
  opts.resolve = fileResolver(dirs, lib ? { system: lib.include } : {});
  opts.defines = { ...(nostdlib ? {} : { __STDC_HOSTED__: '1' }), ...lib?.defines, ...defines };
  opts.undefs = undefs;
  opts.libc = lib;
  const path = resolvePath(files[0]);
  const text = decodeSource(readFileSync(path));
  if (mode === 'E') {
    process.stdout.write(preprocessOnly(text, files[0], opts));
    return 0;
  }
  if (mode === 'tokens') {
    for (const t of preprocess(text, files[0], opts).tokens) console.log(`${t.file}:${t.line}:${t.col}\t${t.kind}\t${t.text}`);
    return 0;
  }
  const r = tk.instrument(instruments, () => compileProgram(files.map((f, i) => ({ path: f, text: i ? decodeSource(readFileSync(resolvePath(f))) : text })), opts));
  if (timer) console.error(timer.report());
  for (const w of r.warnings) console.error(w);
  const json = (x: unknown) =>
    JSON.stringify(
      x,
      (k, v) => {
        if (typeof v === 'bigint') return v.toString();
        if (v instanceof Set) return [...v];
        if (k === 'cg' || k === 'hide') return undefined;
        if ((k === 'sym' || k === 'lit') && v && typeof v === 'object') return v.name ?? `str#${v.id}`;
        if (k === 'type' && v && typeof v === 'object' && 'k' in v) return typeStr(v);
        return v;
      },
      2,
    );
  switch (mode) {
    case 'ast':
      console.log(json(r.ast));
      return 0;
    case 'typed':
      console.log(json({ globals: r.unit.globals.map(g => ({ name: g.name, init: g.init })), funcs: r.unit.funcs }));
      return 0;
    case 'mid':
      for (const f of r.program.ir.fns) console.log(`${f}\n`);
      return 0;
    case 'trace':
      for (const f of r.program.ir.fns)
        for (const v of f.values()) if (v.loc) console.log(`${f.name}  ${String(v).padEnd(48)} ;; ${v.loc.where}  ${v.loc.text ?? ''}`);
      return 0;
    case 'run': {
      const args = [files[0].replace(/\.c$/, ''), ...progArgs];
      if (dir && !existsSync(dir)) {
        console.error(`ctk-c: --dir ${dir}: no such directory`);
        return 2;
      }
      const layout = r.program.profile;
      const profiled = (p: Profile | undefined) => {
        if (!p) return;
        const file = profileOut ?? `${files[0].replace(/\.c$/, '')}.profile.json`;
        writeFileSync(file, JSON.stringify(p, null, 1) + '\n');
        process.stderr.write(`${profileText(p)}ctk-c: the profile is in ${file}\n`);
      };
      if (nostdlib) {
        // freestanding: the test host's "env" functions, and the profile clock and counters (PR #24 review)
        const res = run(r.program, { profile: layout });
        process.stdout.write(res.out);
        profiled(res.profile);
        return res.code & 0xff;
      }
      if (engine === 'native') {
        const host = buildWasiHost();
        const tmp = mkdtempSync(join(tmpdir(), 'ctk-c-run-'));
        const so = join(tmp, 'prog.so');
        compileNative(r.program, so);
        const root = dir ?? join(tmp, 'root');
        if (!dir) mkdirSync(root);
        const counters = join(tmp, 'profile.bin');
        const pflags = layout ? ['--profile-out', counters, String(layout.base), String(layout.bytes)] : [];
        const res = spawnSync(host, [...pflags, '--dir', root, so, ...args], { stdio: 'inherit' });
        if (layout && existsSync(counters)) profiled(readProfile(layout, new Uint8Array(readFileSync(counters))));
        rmSync(tmp, { recursive: true, force: true });
        return res.status ?? 134;
      }
      if (engine !== 'interp' && engine !== 'rv32emu') {
        console.error(`ctk-c: unknown engine ${engine} (interp, native, rv32emu)`);
        return 2;
      }
      const fs = dir ? loadDir(dir) : memFS();
      const wasi: WasiOptions = {
        args,
        env: [],
        fs,
        write: (fd, b) => (fd === 1 ? process.stdout : process.stderr).write(b),
        // stdin when it is a pipe or a file (not a terminal, not /dev/null)
        stdin: (() => {
          const st = fstatSync(0);
          return st.isFIFO() || st.isFile() ? new Uint8Array(readFileSync(0)) : new Uint8Array(0);
        })(),
      };
      const res = engine === 'rv32emu' ? runRv32Emu(r.program, { ...wasi, profile: layout }) : runWasi(r.program, { ...wasi, profile: layout });
      profiled(res.profile);
      if (dir) saveDir(fs, dir);
      return res.code & 0xff;
    }
  }
  const wasmFile = out ?? files[0].replace(/\.c$/, '') + '.wasm';
  writeFileSync(wasmFile, wasmBinary(r.program));
  if (r.program.profile) writeFileSync(`${wasmFile}.profile-layout.json`, JSON.stringify(r.program.profile) + '\n');
  return 0;
}


try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  if (e instanceof CError) {
    console.error(e.message);
    process.exitCode = 1;
  } else throw e;
}
