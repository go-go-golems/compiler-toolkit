// index.ts — ctk-c's API: C source text in, a wasm module out, and every stage on the way for whoever wants to look
// at one (the CLI's print flags, the tests). Nothing here touches node: where files come from is the caller's
// business (`resolve`, for #include), so the compiler can run anywhere the toolkit does.

import { preprocess, preprocessedText } from './pp.ts';
import type { IncludeResolver } from './pp.ts';
import { parse } from './parse.ts';
import type { External } from './ast.ts';
import { analyze } from './sema.ts';
import type { TUnit } from './tast.ts';
import { codegen } from './codegen.ts';
import type { ModuleOut } from './codegen.ts';
import { checkTree, optimize } from './opt.ts';
import type { PassOptions } from './opt.ts';
import { emitModule } from './emit.ts';
import type { EmittedFunc } from './emit.ts';
import { encode } from './encode.ts';
import type { Token } from './lex.ts';
import { link } from './link.ts';
import type { LinkInput } from './link.ts';
import { validate } from '@go-go-golems/ctk-wasm';
import type { WasmModule } from '@go-go-golems/ctk-wasm';

import { CError } from './diag.ts';
export { CError } from './diag.ts';
export type { IncludeResolver } from './pp.ts';
export { decodeSource, preprocess, preprocessedText } from './pp.ts';
export { parse } from './parse.ts';
export { analyze } from './sema.ts';
export { codegen } from './codegen.ts';
export { emitModule } from './emit.ts';
export { encode } from './encode.ts';
export { optimize } from './opt.ts';
export type { PassOptions } from './opt.ts';
export { printTree } from './wir.ts';
export { link } from './link.ts';
export type { Program } from './link.ts';

export interface CompileOptions {
  /** finds #include files: (name, angled, includingFile) → {path, text} or null */
  resolve?: IncludeResolver;
  /** -D NAME=VALUE ('' for an empty definition) */
  defines?: Record<string, string>;
  undefs?: string[];
  /** 0: no tree optimization; 1 (the default): constant folding and peepholes */
  opt?: 0 | 1;
  /** the passes after the tree optimizer's fixpoint (opt.ts PassOptions; each on by default with opt 1) */
  passes?: PassOptions;
  /** compile every function with the basic-block (goto) scheme */
  gotoAll?: boolean;
  /** CTK-014 prototype (codegen.ts CodegenOptions.inlineCopy): constant-size copies up to this many bytes as loads and
   * stores instead of memory.copy; default 0 (off), or the environment's CTK_C_INLINE_COPY, for experiments */
  inlineCopy?: number;
  /** check the trees' invariants after codegen and after each pass, and validate the module (apps/wasm's validator) */
  check?: boolean;
  stackSize?: number;
  /**
   * the C library's sources, compiled and linked with the program (hosted: `__STDC_HOSTED__` is 1, an undefined
   * function is an error, a program with `main` is a WASI command whose `_start` is in the library's `crt1.c`).
   * null or absent: freestanding (-nostdlib), undefined functions are imports from `env`, `main` is exported
   */
  libc?: SourceFile[] | null;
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
  out: ModuleOut;
  module: WasmModule;
  funcs: EmittedFunc[];
  bytes: Uint8Array;
  warnings: string[];
}

/** compile one translation unit (and the C library, if opts.libc); throws CError (with file:line:col) on the first error */
export function compile(source: string, path: string, opts: CompileOptions = {}): CompileResult {
  return compileProgram([{ path, text: source }], opts);
}

/** one translation unit through the front end: preprocessed, parsed and analyzed */
interface FrontEnd {
  tokens: Token[];
  files: Map<string, string>;
  ast: External[];
  unit: TUnit;
}

function frontEnd(f: SourceFile, opts: CompileOptions, defines: Record<string, string>): FrontEnd {
  const { tokens, files } = preprocess(f.text, f.path, { resolve: opts.resolve, defines, undefs: opts.undefs });
  const ast = parse(tokens);
  return { tokens, files, ast, unit: analyze(ast, { hosted: !!opts.libc }) };
}

/**
 * the C library's units after the front end, by path, text and defines: analyzed units are never modified by linking
 * or code generation, so one analysis serves every program a process compiles (a corpus run analyzes the library once)
 */
const libCache = new Map<string, FrontEnd>();

/**
 * compile translation units into one module, linked as a static linker would (link.ts), with the C library when
 * opts.libc is given. The result's tokens, files, ast and unit are the first unit's; `files` has every file read.
 */
export function compileProgram(inputs: SourceFile[], opts: CompileOptions = {}): CompileResult {
  if (!inputs.length) throw new CError(null, 'no input files');
  const hosted = !!opts.libc;
  const defines = { ...(hosted ? { __STDC_HOSTED__: '1' } : {}), ...opts.defines };
  const users = inputs.map(f => frontEnd(f, opts, defines));
  const parts: LinkInput[] = users.map(u => ({ unit: u.unit, lib: false }));
  const files = new Map<string, string>();
  for (const u of users) for (const [p, t] of u.files) files.set(p, t);
  if (hosted) {
    const hasMain = users.some(u => u.unit.funcs.some(f => f.sym.name === 'main' && f.sym.linkage === 'external'));
    for (const f of opts.libc!) {
      if (/(^|\/)crt1\.c$/.test(f.path) && !hasMain) continue;
      const key = `${f.path}\0${f.text}\0${JSON.stringify(defines)}\0${(opts.undefs ?? []).join(',')}`;
      let fe = libCache.get(key);
      if (!fe) libCache.set(key, (fe = frontEnd(f, opts, defines)));
      parts.push({ unit: fe.unit, lib: true });
      for (const [p, t] of fe.files) files.set(p, t);
    }
  }
  const prog = link(parts);
  const sources = new Map<string, string[]>();
  for (const [p, text] of files) sources.set(p, text.split('\n'));
  const inlineCopy = opts.inlineCopy ?? Number((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.['CTK_C_INLINE_COPY'] ?? 0);
  const out = codegen(prog, { gotoAll: opts.gotoAll, stackSize: opts.stackSize, sources, exportMain: !hosted, allowUndefined: !hosted, inlineCopy });
  if (opts.check) for (const f of out.funcs) checkTree(f.root, `${f.name} after codegen`);
  if ((opts.opt ?? 1) > 0) optimize(out, { check: opts.check, passes: opts.passes });
  const { module, funcs } = emitModule(out);
  if (opts.check) validate(module);
  const bytes = encode(module);
  const first = users[0];
  return { tokens: first.tokens, files, ast: first.ast, unit: first.unit, out, module, funcs, bytes, warnings: users.flatMap(u => u.unit.warnings) };
}

/** just the preprocessor's output, as text (-E) */
export function preprocessOnly(source: string, path: string, opts: CompileOptions = {}): string {
  return preprocessedText(preprocess(source, path, { resolve: opts.resolve, defines: opts.defines, undefs: opts.undefs }).tokens);
}
