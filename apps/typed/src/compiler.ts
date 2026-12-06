// compiler.ts — the compiler as a toolkit stage graph (tk.graph): each stage named, with the stages it reads, computed
// when asked for and cached until a stage it depends on changes.
//
//   project ──> r0 ──> optimized ──> rv32 ──> machine ──> image ──> listing
//   pipeline ─────────┘    (the pipeline's passes; `trace` keeps the IR after each)
//
// `set('pipeline', 'speed')` recomputes optimized and everything after it, and nothing before.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { TypedModule } from './ir.ts';
import { compile, type Project } from './project.ts';
import { optimize, type PassStep } from './passes/pipelines.ts';
import { emit, image, listing, select } from './backend/index.ts';

/** `pipeline`: a pipeline's name or a list of pass names; `trace` keeps the program after each pass that changed it */
export function compiler(project: Project, pipeline: string | readonly string[] = 'r0', opts: { trace?: boolean } = {}) {
  return tk
    .graph('typed -> rv32')
    .node('project', () => project)
    .node('pipeline', () => pipeline)
    .node('r0', ['project'], (p: Project) => compile(p))
    .node('optimized', ['r0', 'pipeline'], (m: TypedModule, p: string | readonly string[]) => optimize(m, p, opts))
    .node('rv32', ['optimized'], (o: { module: TypedModule }) => select(o.module))
    .node('machine', ['rv32'], (rv: any) => emit(rv))
    .node('image', ['rv32', 'machine'], (rv: any, m: any) => image(rv, m))
    .node('listing', ['image'], (img: any) => listing(img));
}
export type { PassStep };
