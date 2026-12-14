// compiler.ts — the compiler as a toolkit stage graph (tk.graph): each stage named, with the stages it reads, computed
// when asked for and cached until a stage it depends on changes.
//
//   project ──> r0 ──> optimizer ──> optimized ──> rv32 ──> machine ──> image ──> listing
//   pipeline ──────────────────────┘    (the pipeline's passes; `trace` keeps the IR after each)
//
// `set('pipeline', 'speed')` recomputes optimized and everything after it, and nothing before.

import { tk } from '@go-go-golems/compiler-toolkit';
import { compile, type Project } from './project.ts';
import { optimizer, type PassStep, type OptimizeOptions, type TypedPipeline } from './passes/pipelines.ts';
import { emit, image, listing, select } from './backend/index.ts';

/** A named pipeline, a list of passes or a named pipeline with specific slots disabled.
 * Each r0 owns its replay state. Changing the project drops it, changing the pipeline reuses a prefix. */
export function compiler<E = undefined>(
  project: Project,
  pipeline: TypedPipeline = 'r0',
  opts: OptimizeOptions<E> & { inspect?: boolean } = {},
) {
  return tk
    .graph('typed -> rv32')
    .node('project', () => project)
    .node('pipeline', () => pipeline)
    .node('r0', ['project'], (p: Project) => compile(p))
    .node('optimizer', ['r0'], m => optimizer(m, opts))
    .node('optimized', ['optimizer', 'pipeline'], (run, p) => run(p))
    .node('rv32', ['optimized'], o => select(o.module))
    .node('machine', ['rv32'], rv => emit(rv, opts.inspect))
    .node('image', ['rv32', 'machine'], image)
    .node('listing', ['image'], img => listing(img));
}
export type { PassStep };
