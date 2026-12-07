// index.ts — ctk-c's API: C source text in, a program in mid out (lower.ts: the module description and its functions
// in mid's SSA IR, which apps/wasm's interpreter runs and ctk-backend compiles), and every stage on the way for whoever
// wants to look at one (the CLI's print flags, the tests). Nothing here touches node: where files come from is the
// caller's business (`resolve`, for #include; run/midfile.ts writes and reads programs in files), so the compiler can
// run anywhere the toolkit does.

import { preprocess, preprocessedText } from './front/pp.ts';
import type { IncludeResolver } from './front/pp.ts';
import { parse } from './front/parse.ts';
import type { External } from './front/ast.ts';
import { analyze } from './sema/sema.ts';
import type { TUnit } from './sema/tast.ts';
import { DATA_BASE, lower } from './lower/lower.ts';
import type { Lowered } from './lower/lower.ts';
import type { Token } from './front/lex.ts';
import { link } from './link/link.ts';
import type { LinkInput } from './link/link.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { keepCollectorsCalled, keepGcRoots, optimizeMid, profileMid, removeDeadFunctions, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidIR, ProfileMode } from '@go-go-golems/ctk-mid';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import type { MidProgram } from './lower/lower.ts';
import { selectMembers } from './link/archive.ts';
import type { Library } from './link/archive.ts';
export type { Library, MemberIndex } from './link/archive.ts';
export { selectMembers, unitSymbols } from './link/archive.ts';

import { CError } from './diag.ts';
export { CError } from './diag.ts';
export type { IncludeResolver } from './front/pp.ts';
export { decodeSource, preprocess, preprocessedText } from './front/pp.ts';
export { parse } from './front/parse.ts';
export { analyze } from './sema/sema.ts';
export { lower } from './lower/lower.ts';
export type { Lowered, MidProgram } from './lower/lower.ts';
export { link } from './link/link.ts';
export type { Program } from './link/link.ts';

export interface CompileOptions {
  /** finds #include files: (name, angled, includingFile) → {path, text} or null */
  resolve?: IncludeResolver;
  /** -D NAME=VALUE ('' for an empty definition) */
  defines?: Record<string, string>;
  undefs?: string[];
  /** check the IR after lowering: tk.std.verifySSA (dominance, block parameters' arity) and mid's verifyMid (types,
     frames, facts) */
  check?: boolean;
  stackSize?: number;
  /** -fwrapv: signed arithmetic wraps (no `nsw` on it); off by default, as in GCC and clang */
  wrapv?: boolean;
  /** -fwrapv-pointer: pointer arithmetic wraps (no `inbounds` on it); off by default, as in GCC */
  wrapvPointer?: boolean;
  /** mid's optimizer (@go-go-golems/ctk-mid's optimizeMid) on the lowered program: default on; false is -O0 */
  optimize?: boolean;
  /**
   * -fprofile[=calls|blocks|time]: counters of calls (and blocks, and time) in the program's memory, added after the
   * optimizer (@go-go-golems/ctk-mid's profileMid; `program.profile` says where they are). Off by default; without it
   * nothing of the program changes.
   */
  profile?: ProfileMode;
  /** for bisecting a miscompile: the optimizer's passes to leave out (`gvn`, `licm`, …; optimizeMid's `skip`) */
  optimizeSkip?: string[];
  /** for bisecting a miscompile: run the per-function passes only on the functions lo..hi-1 (optimizeMid's `functions`) */
  optimizeFunctions?: [number, number];
  /**
   * -fgc-roots[=f,g]: roots for a conservative GC that scans the shadow stack (MicroPython's): before every call that
   * may reach one of the named collector functions (true: before every call), the values live across it are stored into
   * the caller's frame (@go-go-golems/ctk-mid's keepGcRoots, after the optimizer). Off by default.
   */
  gcRoots?: boolean | string[];
  /**
   * the C library, an archive (archive.ts; libc/library.ts's wasiLibc() is wasi-libc), linked with the program the way
   * a static linker takes an archive's members (hosted: `__STDC_HOSTED__` is 1, an undefined function is an error, a
   * program with `main` is a WASI command whose `_start` is the library's). null or absent: freestanding (-nostdlib),
   * undefined functions are imports from `env`, `main` is exported
   */
  libc?: Library | null;
  /**
   * called after each stage, for tools that watch the compiler (the compiler workbench times the stages and prints
   * the functions it traces): 'preprocess', 'parse' and 'analyze' for each input (`file`), 'libc' (the library's
   * members, front ends made), 'link', 'lower' (`ir`, the program in mid), each pass of the optimizer on each function
   * (optimizeMid's observe: `ir` and `fn`), and 'dead' (`ir`). It must not change the program; the output is the same
   * with it or without it.
   */
  observe?: CompileObserver;
}

/** CompileOptions.observe */
export type CompileObserver = (stage: string, at: { file?: string; ir?: ModuleOf<MidIR>; fn?: Fn<any> }) => void;

/** a source file: its path (for #include "…" and positions) and its text */
export interface SourceFile {
  path: string;
  text: string;
}

export interface CompileResult {
  tokens: Token[];
  /** the source text of every file read, by path (for positions with their line's text) */
  files: Map<string, string>;
  ast: External[];
  unit: TUnit;
  /** the program: its module description and its functions in mid */
  program: Lowered;
  warnings: string[];
}

/**
 * A program as a Wasm binary: its mid through ctk-backend's Wasm emitter (legalization, then the structurizer: design
 * §5.1) into the module description, encoded. The program is not changed (its functions are copied first).
 */
export function wasmBinary(p: MidProgram): Uint8Array {
  return encode(emitModule(p.module, p.ir.clone()).module);
}

/** compile one translation unit (and the C library, if opts.libc); throws CError (with file:line:col) on the first error */
export function compile(source: string, path: string, opts: CompileOptions = {}): CompileResult {
  return compileProgram([{ path, text: source }], opts);
}

/** the optimizer's bisection options from environment variables, for node entry points to pass on (the CLI, the
 * real-world harness, the corpora; CTK-015's script 19): CTK_OPT_SKIP=gvn,licm and CTK_OPT_FUNCS=lo-hi. The compiler
 * itself reads no environment, so it runs where there is no `process` (PR #16 review). */
export function optimizerBisection(env: Record<string, string | undefined>): Pick<CompileOptions, 'optimizeSkip' | 'optimizeFunctions'> {
  const funcs = env['CTK_OPT_FUNCS']?.split('-').map(Number);
  return {
    optimizeSkip: env['CTK_OPT_SKIP']?.split(','),
    optimizeFunctions: funcs?.length === 2 && funcs.every(Number.isInteger) ? [funcs[0]!, funcs[1]!] : undefined,
  };
}

/** one translation unit through the front end: preprocessed, parsed and analyzed */
interface FrontEnd {
  tokens: Token[];
  files: Map<string, string>;
  ast: External[];
  unit: TUnit;
}

function frontEnd(f: SourceFile, opts: CompileOptions, defines: Record<string, string>): FrontEnd {
  const seen = opts.observe ?? (() => {});
  const { tokens, files } = preprocess(f.text, f.path, { resolve: opts.resolve, defines, undefs: opts.undefs });
  seen('preprocess', { file: f.path });
  const ast = parse(tokens);
  seen('parse', { file: f.path });
  const unit = analyze(ast, { hosted: !!opts.libc });
  seen('analyze', { file: f.path });
  return { tokens, files, ast, unit };
}

/**
 * compile translation units into one module, linked as a static linker would (link.ts), with the C library when
 * opts.libc is given. The result's tokens, files, ast and unit are the first unit's; `files` has every file read.
 */
export function compileProgram(inputs: SourceFile[], opts: CompileOptions = {}): CompileResult {
  if (!inputs.length) throw new CError(null, 'no input files');
  const seen = opts.observe ?? (() => {});
  const hosted = !!opts.libc;
  const lib = opts.libc ?? null;
  const defines = { ...(hosted ? { __STDC_HOSTED__: '1' } : {}), ...lib?.defines, ...opts.defines };
  const users = inputs.map(f => frontEnd(f, opts, defines));
  const parts: LinkInput[] = users.map(u => ({ unit: u.unit, lib: false }));
  const files = new Map<string, string>();
  for (const u of users) for (const [p, t] of u.files) files.set(p, t);
  if (lib) {
    // the archive's members the program needs (each analyzed once per process: a unit is never modified by linking
    // or code generation, so one analysis serves every program a process compiles)
    const main = users.flatMap(u => u.unit.funcs).find(f => f.sym.name === 'main' && f.sym.linkage === 'external')?.sym ?? null;
    for (const i of selectMembers(lib, users.map(u => u.unit), main)) {
      const m = lib.member(i);
      parts.push({ unit: m.unit, lib: true });
      for (const [p, t] of m.files) files.set(p, t);
    }
    seen('libc', {});
  }
  const prog = link(parts, { wasiMain: !!lib?.wasiMain });
  seen('link', {});
  const sources = new Map<string, string[]>();
  for (const [p, text] of files) sources.set(p, text.split('\n'));
  const program = lower(prog, { stackSize: opts.stackSize, wrapv: opts.wrapv, wrapvPointer: opts.wrapvPointer, sources, exportMain: !hosted, allowUndefined: !hosted });
  seen('lower', { ir: program.ir });
  if (opts.check) program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  // the named collectors stay calls through the optimizer, so the gc-roots pass finds them
  if (Array.isArray(opts.gcRoots)) keepCollectorsCalled(program.ir, opts.gcRoots);
  if (opts.optimize !== false) {
    // C makes an access outside every object undefined, so an unused load may go; no object lies below the static
    // data (the stack and the heap are above it); the program is whole, so an object whose address the code never lets
    // escape is reached only at its own address (alias.ts)
    optimizeMid(program.ir, {
      memoryUB: true, lowestObject: DATA_BASE, wholeProgram: { addressedInData: program.addressedInData, tableFunctions: program.tableFunctions },
      skip: opts.optimizeSkip, functions: opts.optimizeFunctions,
      observe: opts.observe && ((pass, fn) => seen(pass, { ir: program.ir, fn })),
    });
    // the functions every call of which was inlined, and the others nothing reaches
    removeDeadFunctions(program.module, program.ir);
    seen('dead', { ir: program.ir });
    if (opts.check) program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  }
  if (opts.gcRoots) {
    keepGcRoots(program.ir, { collectors: opts.gcRoots === true ? [] : opts.gcRoots });
    seen('gcroots', { ir: program.ir });
    if (opts.check) program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  }
  if (opts.profile) {
    program.profile = profileMid(program.ir, program.module, { mode: opts.profile });
    seen('profile', { ir: program.ir });
    if (opts.check) program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  }
  const first = users[0];
  return { tokens: first.tokens, files, ast: first.ast, unit: first.unit, program, warnings: users.flatMap(u => u.unit.warnings) };
}

/** just the preprocessor's output, as text (-E) */
export function preprocessOnly(source: string, path: string, opts: CompileOptions = {}): string {
  return preprocessedText(preprocess(source, path, { resolve: opts.resolve, defines: opts.defines, undefs: opts.undefs }).tokens);
}
