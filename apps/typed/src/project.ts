// project.ts — Typed projects and their compilation to the `typed` IR. A project is a directory of `.typed` sources and
// a `project.json` (title, pipeline, per-function input specs for the evaluator's cases). The sources named in
// project.json come first, then the remaining `.typed` files in name order; they are concatenated, each ending in a
// newline, into one program, and a file map records where each file starts, so a position in the program reads as a
// file, line and column. A port of the workbench's src/typed/project.ts.

import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Module } from '@go-go-golems/compiler-toolkit';
import { Typed, type ModuleMeta, type TypedModule } from './ir.ts';
import { compileTape, TypedSyntaxError, type TapeProgram } from './frontend/parser.ts';
import { lift, positions } from './frontend/lift.ts';
import type { FunctionInputs, ProgramInputs } from './eval.ts';

export interface ProjectMeta {
  title: string;
  about: string;
  /** the pipeline the project is meant for (r0, O1, O2, speed, loops, …) */
  pipeline: string;
  inputs: ProgramInputs;
  sources: string[];
  /** entry points: cases are generated for these functions only */
  entries?: string[];
  /** `candela`: derive the inputs from the program (candelaInputs) */
  inputsFrom?: string;
  [field: string]: unknown;
}

export interface SourceFile {
  name: string;
  /** offset of the file's first character in the program */
  start: number;
  /** line of the file's first line in the program (1-based) */
  line: number;
  lines: number;
}

export interface Project {
  id: string;
  /** the program's name: the id with '-' turned into '_' */
  name: string;
  meta: ProjectMeta;
  source: string;
  files: SourceFile[];
}

const joinText = (x: unknown): string => (Array.isArray(x) ? x.join('\n') : String(x ?? ''));

/** A project from its files (name -> text): project.json and .typed sources; other files are ignored. */
export function projectFrom(id: string, files: Readonly<Record<string, string>>): Project {
  let m: Record<string, unknown> = {};
  if (files['project.json']) m = JSON.parse(files['project.json']);
  const typed = Object.keys(files)
    .filter(f => f.endsWith('.typed'))
    .sort();
  const named = Array.isArray(m.sources) ? (m.sources as string[]) : [];
  const sources = named.filter(f => files[f] !== undefined).concat(typed.filter(f => !named.includes(f)));
  const meta = {
    title: id,
    pipeline: 'O2',
    inputs: {},
    ...m,
    about: joinText(m.about),
    sources,
  } as ProjectMeta;
  let source = '',
    line = 1;
  const out: SourceFile[] = [];
  for (const f of sources) {
    let t = files[f];
    if (!t.endsWith('\n')) t += '\n';
    const n = t.split('\n').length - 1;
    out.push({ name: f, start: source.length, line, lines: n });
    source += t;
    line += n;
  }
  return { id, name: id.replace(/-/g, '_'), meta, source, files: out };
}

/** A project from a directory, or a single `.typed` file (a project of one source). */
export function readProject(path: string): Project {
  if (path.endsWith('.typed')) {
    const name = basename(path);
    return projectFrom(name.replace(/\.typed$/, ''), { [name]: readFileSync(path, 'utf8') });
  }
  const files: Record<string, string> = {};
  for (const f of readdirSync(path))
    if (f === 'project.json' || f.endsWith('.typed')) files[f] = readFileSync(join(path, f), 'utf8');
  return projectFrom(basename(path), files);
}

/** A front-end error at a place in a project: `file:line:col: message` */
export class CompileError extends Error {
  declare file: string;
  declare line: number;
  declare col: number;
  declare detail: string;
  constructor(file: string, line: number, col: number, detail: string) {
    super(`${file}:${line}:${col}: ${detail}`);
    this.name = 'CompileError';
    this.file = file;
    this.line = line;
    this.col = col;
    this.detail = detail;
  }
}

/** where a program line is: its file and line in that file */
export function fileLine(p: Project, line: number): { file: string; line: number } {
  let f = p.files[0] ?? { name: 'main.typed', line: 1 };
  for (const x of p.files) if (x.line <= line) f = x;
  return { file: f.name, line: line - f.line + 1 };
}

/** the front end's tape of a project; front-end errors become CompileErrors at their file and line */
export function frontEnd(p: Project): TapeProgram {
  try {
    return compileTape(p.source);
  } catch (e) {
    if (e instanceof TypedSyntaxError) {
      const w = fileLine(p, e.line);
      throw new CompileError(w.file, w.line, e.col, e.message.replace(/^\d+:\d+: /, ''));
    }
    if (e instanceof SyntaxError) {
      const m = /^(\d+):(\d+): (.*)$/s.exec(e.message);
      if (m) {
        const w = fileLine(p, +m[1]);
        throw new CompileError(w.file, w.line, +m[2], m[3]);
      }
      throw new CompileError(p.files[0]?.name ?? p.id, 1, 1, e.message);
    }
    throw e;
  }
}

const layouts = (m: Map<string, Map<string, any>>) =>
  Object.fromEntries(Array.from(m, ([name, fields]) => [name, Object.fromEntries(fields)]));

/** r0: a project's program in the `typed` IR, one function per source function (source order) */
export function compile(p: Project): TypedModule {
  const prog = frontEnd(p);
  const mod = new Module(Typed) as TypedModule;
  const meta: ModuleMeta = {
    program: p.name,
    records: layouts(prog.records),
    enums: layouts(prog.enums),
    files: p.files.map(f => ({ name: f.name, start: f.start, lines: f.lines })),
    order: prog.functions.map(f => f.name),
  };
  Object.assign(mod.meta, meta);
  const where = positions(p.source, p.files);
  for (const f of prog.functions) lift(mod, prog, f, where);
  mod.meta.inputs = projectInputs(p, mod);
  if (p.meta.entries) mod.meta.entries = p.meta.entries.slice();
  return mod;
}

/** compile one source text (a project of one file, `main.typed`) */
export function compileSource(source: string, inputs: ProgramInputs = {}): TypedModule {
  return compile(projectFrom('main', { 'main.typed': source, 'project.json': JSON.stringify({ inputs }) }));
}

/** the evaluator's input specs of a project: its project.json's, or derived (Candela) */
export function projectInputs(p: Project, mod: TypedModule): ProgramInputs {
  if (p.meta.inputsFrom === 'candela') return { ...candelaInputs(mod), ...p.meta.inputs };
  return p.meta.inputs ?? {};
}

/**
 * Input specs for Candela's functions that take its kernel record K or a buffer: K's row buffers hold 512 f32s in
 * [0, 4], the scene index is one of the 18, the per-hit fields are in range; skyBuild and cdlSky fill the 64 x 64 x 3
 * sky table, so their K gets 12288 f32s. A port of the workbench's candelaInputs.
 */
export function candelaInputs(mod: TypedModule): ProgramInputs {
  const rows = (n: number) => ({ floats: [n, n], range: [0, 4] });
  const kSpec = (sky: number) => ({
    record: {
      bU: rows(512),
      bO: rows(512),
      bL: rows(512),
      bB: rows(512),
      bS: rows(512),
      etab: rows(512),
      sky: rows(sky),
      scene: { oneOf: Array.from({ length: 18 }, (_, i) => i) },
      spectral: { bool: true },
      skyOn: { bool: true },
      rngS: [1, 2147483647],
      gTime: [0, 1],
      gLam: [380, 780],
      gTau: [0, 1],
      gTri: [0, 7],
      gBary__x: [0, 1],
      gBary__y: [0, 1],
    },
  });
  const skyWriters = new Set(['skyBuild', 'cdlSky']);
  const inputs: Record<string, FunctionInputs> = {};
  for (const f of mod.fns) {
    const { sig, locals } = f.meta as { sig: { params: string[] }; locals: { name: string }[] };
    const spec: Record<string, unknown> = {};
    sig.params.forEach((t, i) => {
      if (t === 'K') spec[locals[i].name] = kSpec(skyWriters.has(f.name) ? 12288 : 512);
      else if (t === 'buffer') spec[locals[i].name] = rows(512);
    });
    if (Object.keys(spec).length) inputs[f.name] = spec as FunctionInputs;
  }
  return inputs;
}
