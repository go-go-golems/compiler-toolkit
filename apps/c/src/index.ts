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
import { emitModule } from './emit.ts';
import type { EmittedFunc } from './emit.ts';
import { encode } from './encode.ts';
import type { Token } from './lex.ts';
import { validate } from '@go-go-golems/ctk-wasm';
import type { WasmModule } from '@go-go-golems/ctk-wasm';

export { CError } from './diag.ts';
export type { IncludeResolver } from './pp.ts';
export { preprocess, preprocessedText } from './pp.ts';
export { parse } from './parse.ts';
export { analyze } from './sema.ts';
export { codegen } from './codegen.ts';
export { emitModule } from './emit.ts';
export { encode } from './encode.ts';
export { optimize } from './opt.ts';
export { printTree } from './wir.ts';

export interface CompileOptions {
  /** finds #include files: (name, angled, includingFile) → {path, text} or null */
  resolve?: IncludeResolver;
  /** -D NAME=VALUE ('' for an empty definition) */
  defines?: Record<string, string>;
  undefs?: string[];
  /** 0: no tree optimization; 1 (the default): constant folding and peepholes */
  opt?: 0 | 1;
  /** compile every function with the basic-block (goto) scheme */
  gotoAll?: boolean;
  /** check the trees' invariants after codegen and after each pass, and validate the module (apps/wasm's validator) */
  check?: boolean;
  stackSize?: number;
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

/** compile one translation unit; throws CError (with file:line:col) on the first error */
export function compile(source: string, path: string, opts: CompileOptions = {}): CompileResult {
  const { tokens, files } = preprocess(source, path, { resolve: opts.resolve, defines: opts.defines, undefs: opts.undefs });
  const ast = parse(tokens);
  const unit = analyze(ast);
  const sources = new Map<string, string[]>();
  for (const [p, text] of files) sources.set(p, text.split('\n'));
  const out = codegen(unit, { gotoAll: opts.gotoAll, stackSize: opts.stackSize, sources });
  if (opts.check) for (const f of out.funcs) checkTree(f.root, `${f.name} after codegen`);
  if ((opts.opt ?? 1) > 0) optimize(out, { check: opts.check });
  const { module, funcs } = emitModule(out);
  if (opts.check) validate(module);
  const bytes = encode(module);
  return { tokens, files, ast, unit, out, module, funcs, bytes, warnings: unit.warnings };
}

/** just the preprocessor's output, as text (-E) */
export function preprocessOnly(source: string, path: string, opts: CompileOptions = {}): string {
  return preprocessedText(preprocess(source, path, { resolve: opts.resolve, defines: opts.defines, undefs: opts.undefs }).tokens);
}
