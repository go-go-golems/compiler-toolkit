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
import { lower } from './lower/lower.ts';
import { DATA_BASE } from './lower/layout.ts';
import type { Lowered } from './lower/lower.ts';
import type { Token } from './front/lex.ts';
import { link } from './link/link.ts';
import type { LinkInput } from './link/link.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Instrument, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { keepCollectorsCalled, keepGcRoots, limitMid, profileMid, removeDeadFunctions, specializeMid, verifyMid, mid } from '@go-go-golems/ctk-mid';
import type { SpecializeReport, WasmModule, MidIR, MidPlan, ProfileMode } from '@go-go-golems/ctk-mid';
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
export type { Lowered } from './lower/lower.ts';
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
  /**
   * mid's optimizer (@go-go-golems/ctk-mid's mid.standard) on the lowered program: default on; false is -O0. To bisect a
   * miscompile, compile under the toolkit's instruments (optimizerBisection below, tk.instruments.skip/only/fuel).
   */
  optimize?: boolean;
  /** Optional transforms within the C optimization phase. The linker still removes dead functions afterward. */
  midPlan?: MidPlan;
  /**
   * mid's interpreter specializer (@go-go-golems/ctk-mid's specializeMid, CTK-045): a call of an interpreter annotated
   * with <ctk/specialize.h> made with constant bytecode is replaced by the interpreter's work for that bytecode. Default
   * on; false (-fno-specialize) only removes the annotations. `onSpecialized` sees its report and the module right
   * after it, before the optimizer (the per-copy check reads them there).
   */
  specialize?: boolean;
  onSpecialized?: (report: SpecializeReport, ir: ModuleOf<MidIR>, wasm: WasmModule) => void;
  /** each value mid's simplify folded because value facts decided it, with the values whose facts it read (OptOptions.onFact) */
  onFact?: (folded: AnyValue, factsFrom: AnyValue[]) => void;
  /**
   * -fprofile[=calls|blocks|time]: counters of calls (and blocks, and time) in the program's memory, added after the
   * optimizer (@go-go-golems/ctk-mid's profileMid; `program.profile` says where they are). Off by default; without it
   * nothing of the program changes.
   */
  profile?: ProfileMode;
  /**
   * A step limit (@go-go-golems/ctk-mid's limitMid): every basic block uses up one step of a counter in the program's
   * memory (`program.stepLimit.address`, an i64 the host sets before each call), and the program traps when none is
   * left. For running code that may not end on the caller's own thread, as a page's editor does. Off by default.
   */
  stepLimit?: boolean;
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
}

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

/** compile one translation unit (and the C library, if opts.libc); throws CError (with file:line:col) on the first error */
export function compile(source: string, path: string, opts: CompileOptions = {}): CompileResult {
  return compileProgram([{ path, text: source }], opts);
}

/**
 * the optimizer's bisection from environment variables, as instruments for node entry points to compile under
 * (tk.instrument(optimizerBisection(process.env), () => compileProgram(…)): the CLI, the real-world harness, the
 * corpora; CTK-015's script 19): CTK_OPT_SKIP=gvn,licm leaves those passes out (tk.instruments.skip), CTK_OPT_FUNCS=lo-hi
 * runs the function passes only on the functions lo..hi-1 (tk.instruments.only), CTK_OPT_FUEL=n lets only the first n
 * pass applications run (tk.instruments.fuel). The compiler itself reads no environment, so it runs where
 * there is no `process` (PR #16 review).
 */
export function optimizerBisection(env: Record<string, string | undefined>): Instrument[] {
  const out: Instrument[] = [];
  const skip = env['CTK_OPT_SKIP']?.split(',').filter(Boolean);
  if (skip?.length) out.push(tk.instruments.skip(skip));
  const funcs = env['CTK_OPT_FUNCS']?.split('-').map(Number);
  if (funcs?.length === 2 && funcs.every(Number.isInteger)) out.push(tk.instruments.only([funcs[0]!, funcs[1]!]));
  const fuel = env['CTK_OPT_FUEL'];
  if (fuel !== undefined && fuel !== '' && Number.isInteger(Number(fuel))) out.push(tk.instruments.fuel(Number(fuel)));
  return out;
}

/** one translation unit through the front end: preprocessed, parsed and analyzed */
interface FrontEnd {
  tokens: Token[];
  files: Map<string, string>;
  ast: External[];
  unit: TUnit;
}

function frontEnd(f: SourceFile, opts: CompileOptions, defines: Record<string, string>): FrontEnd {
  const { tokens, files } = tk.stage('preprocess', () => preprocess(f.text, f.path, { resolve: opts.resolve, defines, undefs: opts.undefs }));
  const ast = tk.stage('parse', () => parse(tokens));
  const unit = tk.stage('analyze', () => analyze(ast, { hosted: !!opts.libc }));
  return { tokens, files, ast, unit };
}

/**
 * compile translation units into one module, linked as a static linker would (link.ts), with the C library when
 * opts.libc is given. The result's tokens, files, ast and unit are the first unit's; `files` has every file read.
 *
 * Its steps, as the toolkit's instruments see them (tk.instrument: the compiler workbench traces and times them, the
 * CLI's --time-passes and --verify-each): the stages 'preprocess', 'parse' and 'analyze' for each input, 'libc' (the
 * library's members, front ends made), 'link', 'lower' (its result: the program's module of mid), the optimizer's passes
 * (mid's OPT_PASSES: 'inline' on the module, the others on each function), and the module passes 'dead' and 'gcroots'.
 */
export function compileProgram(inputs: SourceFile[], opts: CompileOptions = {}): CompileResult {
  if (!inputs.length) throw new CError(null, 'no input files');
  const hosted = !!opts.libc;
  const lib = opts.libc ?? null;
  const defines = { ...(hosted ? { __STDC_HOSTED__: '1' } : {}), ...lib?.defines, ...opts.defines };
  const users = inputs.map(f => frontEnd(f, opts, defines));
  const parts: LinkInput[] = users.map(u => ({ unit: u.unit, lib: false }));
  const files = new Map<string, string>();
  for (const u of users) for (const [p, t] of u.files) files.set(p, t);
  if (lib)
    tk.stage('libc', () => {
      // the archive's members the program needs (each analyzed once per process: a unit is never modified by linking
      // or code generation, so one analysis serves every program a process compiles)
      const main = users.flatMap(u => u.unit.funcs).find(f => f.sym.name === 'main' && f.sym.linkage === 'external')?.sym ?? null;
      for (const i of selectMembers(lib, users.map(u => u.unit), main)) {
        const m = lib.member(i);
        parts.push({ unit: m.unit, lib: true });
        for (const [p, t] of m.files) files.set(p, t);
      }
    });
  const prog = tk.stage('link', () => link(parts, { wasiMain: !!lib?.wasiMain }));
  const sources = new Map<string, string[]>();
  for (const [p, text] of files) sources.set(p, text.split('\n'));
  // the lowering, under its name: what it builds is 'lower''s (provenance), and instruments see the module it makes
  let program!: Lowered;
  tk.stage('lower', () => (program = lower(prog, { stackSize: opts.stackSize, wrapv: opts.wrapv, wrapvPointer: opts.wrapvPointer, sources, exportMain: !hosted, allowUndefined: !hosted })).ir);
  if (opts.check) program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const warnings = users.flatMap(u => u.unit.warnings);
  // an annotated interpreter called with constant bytecode, specialized at the call (CTK-045); the markers go either way
  let specialized: SpecializeReport | undefined;
  program.ir.apply(
    tk.pass('specialize').module(m => {
      specialized = specializeMid(m as ModuleOf<MidIR>, { data: program.module.datas, enabled: opts.specialize !== false, log: w => warnings.push(`warning: ${w}`) });
    }),
  );
  opts.onSpecialized?.(specialized!, program.ir, program.module);
  if (opts.check) program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  // the named collectors stay calls through the optimizer, so the gc-roots pass finds them
  if (Array.isArray(opts.gcRoots)) keepCollectorsCalled(program.ir, opts.gcRoots);
  if (opts.optimize !== false) {
    // C makes an access outside every object undefined, so an unused load may go; no object lies below the static
    // data (the stack and the heap are above it); the program is whole, so an object whose address the code never lets
    // escape is reached only at its own address (alias.ts)
    (opts.midPlan ?? mid.standard).run(program.ir, {
      memoryUB: true, lowestObject: DATA_BASE, wholeProgram: { addressedInData: program.addressedInData, tableFunctions: program.tableFunctions },
      log: m => warnings.push(`warning: ${m}`),
      onFact: opts.onFact,
    });
    // the functions every call of which was inlined, and the others nothing reaches
    program.ir.apply(tk.pass('dead').module(m => removeDeadFunctions(program.module, m as ModuleOf<MidIR>)));
    if (opts.check) program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  }
  if (opts.gcRoots) {
    const collectors = opts.gcRoots === true ? [] : opts.gcRoots;
    program.ir.apply(tk.pass('gcroots').module(m => keepGcRoots(m as ModuleOf<MidIR>, { collectors })));
    if (opts.check) program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  }
  if (opts.profile) {
    const mode = opts.profile;
    // a module pass, so instruments see it (and the workbench's trace shows the counters)
    program.ir.apply(tk.pass('profile').module(m => void (program.profile = profileMid(m as ModuleOf<MidIR>, program.module, { mode }))));
    if (opts.check) program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  }
  if (opts.stepLimit) {
    program.ir.apply(tk.pass('steplimit').module(m => void (program.stepLimit = limitMid(m as ModuleOf<MidIR>, program.module, program.stackTop))));
    if (opts.check) program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  }
  const first = users[0];
  return { tokens: first.tokens, files, ast: first.ast, unit: first.unit, program, warnings };
}

/** just the preprocessor's output, as text (-E) */
export function preprocessOnly(source: string, path: string, opts: CompileOptions = {}): string {
  return preprocessedText(preprocess(source, path, { resolve: opts.resolve, defines: opts.defines, undefs: opts.undefs }).tokens);
}
