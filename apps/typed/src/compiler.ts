// compiler.ts — the compiler as a toolkit stage graph (tk.graph): each stage named, with the stages it reads, computed
// when asked for and cached until a stage it depends on changes.
//
//   project ──> r0 ──> optimizer ──> optimized ──> rv32 ──> machine ──> image ──> listing
//   pipeline ──────────────────────┘    (the pipeline's passes; `trace` keeps the IR after each)
//
// `set('pipeline', 'speed')` recomputes optimized and everything after it, and nothing before.

import { tk } from '@go-go-golems/compiler-toolkit';
import { compile, type Project } from './project.ts';
import { optimizer, PIPELINES, type PassStep, type OptimizeOptions, type TypedPipeline } from './passes/pipelines.ts';
import { emit, image, listing, select } from './backend/index.ts';

/** A named pipeline, a list of passes or a named pipeline with specific slots disabled.
 * Each r0 owns its replay state. Changing the project drops it, changing the pipeline reuses a prefix. */
export function compiler<E = undefined>(
  project: Project,
  pipeline: TypedPipeline = 'r0',
  opts: OptimizeOptions<E> & { inspect?: boolean } = {},
) {
  const graph = tk
    .graph('typed -> rv32')
    .doc({ summary: 'Optimize a Typed project and compile its functions for RV32.' })
    .node('project', () => project)
    .node('pipeline', () => pipeline)
    .node('r0', ['project'], (p: Project) => compile(p))
    .node('optimizer', ['r0'], m => optimizer(m, opts))
    .node('optimized', ['optimizer', 'pipeline'], (run, p) => run(p))
    .node('rv32', ['optimized'], o => select(o.module))
    .node('machine', ['rv32'], rv => emit(rv, opts.inspect))
    .node('image', ['rv32', 'machine'], image)
    .node('listing', ['image'], img => listing(img));

  graph.stages().get('project').doc({ summary: 'Source files, entries and input ranges for one compilation.' });
  graph.stages().get('pipeline').doc(() => ({
    summary: 'Choose a pipeline or a list of passes. Disable occurrences by their original slot.',
    detail: 'Named pipelines: ' + Object.keys(PIPELINES).join(', '),
    examples: ["{ name: 'O1', disabled: ['4:fold'] }"],
  }));
  graph.stages().get('r0').output('Initial Typed IR').doc({ summary: 'Parse, type-check and lift the project before optimization.' });
  graph.stages().get('optimizer').doc({ summary: 'Keep pass checkpoints for this initial module across pipeline edits.' });
  graph.stages().get('optimized').output('Optimized Typed IR').doc({
    summary: 'Replay the unchanged pass prefix and run the remaining passes on a copy.',
    detail: 'Inspect module, occurrences, steps, reused and executed together.',
  });
  graph.stages().get('rv32').output('RV32 IR').doc({ summary: 'Select instructions with virtual registers.' });
  graph.stages().get('machine').doc({ summary: 'Allocate registers and emit machine instructions per function.' });
  graph.stages().get('image').output('RV32 image').doc({ summary: 'Assemble emitted functions with their call signatures.' });
  graph.stages().get('listing').output('Disassembly').doc({ summary: 'Disassemble the image into annotated instructions.' });
  return graph;
}
export type { PassStep };
