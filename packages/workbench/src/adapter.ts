// adapter.ts — what a front end implements to get the workbench: the compiler half runs in a Worker (CompilerAdapter:
// compile a project, its outputs per target, the lineage of a value), the page half runs programs (Runner). The shell
// knows nothing of C: ctk-c's adapter is apps/workbench; Typed, Q1, Tix or the Wasm front end could write their own.
//
// A compile returns a trace: every stage the compiler went through (its name, its group, its time, how often it ran)
// and, for the functions the project traces, the IR after each stage that changed them. Outputs (Wasm text, assembly)
// are made when a view asks for one, with their own trace (the backend's stages).

import type { CompileSpec } from './project.ts';
import type { GraphSnapshot } from './graph.ts';
import type { Experiment } from './experiment.ts';

/** which value something is, across the snapshots of one compile (never between compiles) */
export interface ValueId {
  /** the value's identity; a clone has that of the value it copies */
  id: number;
  /** the identities it was made from, nearest first (none: omitted) */
  from?: number[];
}

/** one line of a function's IR: the value it defines, the source position it came from, its block */
export interface IRLine extends Partial<ValueId> {
  help?: string;
  text: string;
  /** the value the line defines or is (`%12`), for lineage */
  ref?: string;
  /** Value history frozen when this step was printed. A later pass may remove or reuse the ref. */
  lineage?: LineageResult;
  /** the source position, `path:line:col` (paths as the compile saw them) */
  loc?: string;
  /** the index of its block in `blocks` */
  block?: number;
}

/** one function's IR at one point of the compile */
export interface IRSnapshot {
  fn: string;
  /** which IR (`mid`, `wasm-rv32`, `x64`, …) */
  ir: string;
  lines: IRLine[];
  /** the control-flow graph: each block's first line and its successors (by name) */
  blocks: { name: string; line: number; succs: string[] }[];
  /** the parameters, which the first line prints */
  params?: ({ ref: string } & ValueId)[];
  /** what the toolkit recorded on each value since the function's snapshot before this one, the erased ones included */
  events?: Record<number, string[]>;
}

/** a stage of the compile: all its runs together */
export interface Stage {
  name: string;
  /** where it belongs: 'front', 'link', 'mid', or a target's id */
  group: string;
  ms: number;
  /** how many times it ran (once per file, or once per function) */
  runs: number;
}

/** a stage as one traced function went through it */
export interface FnStep {
  occurrence?: string;
  /** the order in the trace */
  seq: number;
  stage: string;
  group: string;
  /** whether the function's IR differs from the step before */
  changed: boolean;
  /** the IR after the step, when it changed (and for the first step) */
  ir?: IRSnapshot;
  /** the step removed the function (inlined everywhere, then dead) */
  removed?: boolean;
}

export interface CompileTrace {
  stages: Stage[];
  /** the traced functions' steps, by name */
  functions: Record<string, FnStep[]>;
}

export interface Diagnostic {
  severity: 'error' | 'warning' | 'note';
  message: string;
  file?: string;
  line?: number;
  col?: number;
}

export interface TargetInfo {
  id: string;
  title: string;
  about: string;
  /** a runner kind that runs this target's output in the page, if any */
  runs: boolean;
  /** Bring Output forward on Compile to request this target's inspection passes. */
  inspect?: boolean;
}

export interface CompileSummary {
  graph?: GraphSnapshot;
  ok: boolean;
  ms: number;
  diagnostics: Diagnostic[];
  trace: CompileTrace;
  /** every function of the compiled program, by name, with its size (IR values) */
  functions: { name: string; size: number }[];
  /** every file the compile read (the project's and the library's), by path */
  files: string[];
  /** counts for the header: lines compiled, translation units, library members */
  stats: Record<string, number>;
}

/**
 * a profile of a run, as the Profile view shows it: what the compiled program counted (CompileSpec.profile) — calls of
 * each function, its inclusive and self time (ns) when timed, each basic block's count and its source lines (`file:line`),
 * and per source line its executions and its work (Σ count × values of its blocks). ctk-c's is mid's `Profile`.
 */
export interface RunProfile {
  mode: string;
  functions: { name: string; calls: number; inclNs?: number; selfNs?: number; loc?: string }[];
  blocks: { fn: string; block: string; count: number; values: number; lines: string[] }[];
  lines: { file: string; line: number; count: number; work: number }[];
}

/** what a listing line was emitted for and which registers it names, as the backend recorded them */
export interface CodeLine {
  /** the values (IRLine.id) in the function's last snapshot that it computes */
  values?: number[];
  /** a part that is no value's own computation: 'prologue', 'copy', 'slow path', … */
  part?: string;
  reads?: string[];
  writes?: string[];
  /** what the instruction does, in a few words */
  does?: string;
  /** the listing line it can jump to, where the text does not name a label */
  target?: number;
}

export interface OutputResult {
  graph?: GraphSnapshot;
  experiment?: Experiment;
  target: string;
  /** the listing: Wasm text, or assembly */
  text: string;
  /** the binary (a Wasm module, an RV32 image) */
  binary?: Uint8Array;
  /** Structured-cloneable input for a runner, e.g. a bytecode program. */
  program?: unknown;
  /** Per-line source positions and hover text, resolved in the compiler worker. */
  notes?: Record<number, { loc?: string; help: string }>;
  /** Function labels by listing line. end excludes .size, offset is relative to the code base. */
  symbols?: Record<number, { name: string; end: number; offset: number }>;
  /** The recorded lines of the traced functions, by listing line. */
  code?: Record<number, CodeLine>;
  trace: CompileTrace;
  ms: number;
  /** listing lines that begin a function, by name */
  index: Record<string, number>;
  /** the program was compiled with profiling: what the front end's runners need to read its counters (opaque here) */
  profile?: unknown;
}

export interface LineageRow {
  /** the IR the value is in, or 'source' */
  ir: string;
  text: string;
  /** the pass, rule or lowering that made it (or the source position) */
  how: string;
}

export interface LineageResult {
  ref: string;
  fn: string;
  text: string;
  /** what happened to it (the toolkit's history) */
  history: string[];
  /** the chain back to the source, newest first */
  rows: LineageRow[];
  /** the values it is used by, and those it uses */
  uses: string[];
  args: string[];
}

/** the compiler half of an adapter, in the worker */
export interface CompilerAdapter {
  name: string;
  targets: TargetInfo[];
  /** compile a project's files; keeps the program for outputs and lineage */
  compile(files: Record<string, string>, spec: CompileSpec, progress: (note: string) => void): Promise<CompileSummary>;
  /** the last program's output for a target (made once per compile) */
  output(target: string, progress: (note: string) => void): Promise<OutputResult>;
  /** a value of a function of the last program: `ir` is 'mid' (after the optimizer) or a target's IR */
  lineage(ir: string, fn: string, ref: string): Promise<LineageResult>;
  /** a file the last compile read (a library header, say) */
  file(path: string): Promise<string | null>;
}
