// compiler.ts — the compiler as a toolkit stage graph (tk.graph): each stage named, with the stages it reads, computed
// when asked for and cached until a stage it depends on changes.
//
//   project ──> r0 ──> optimizer ──> optimized ──> rv32 ──> machine ──> image ──> listing
//   pipeline ──────────────────────┘    (the pipeline's passes; `trace` keeps the IR after each)
//
// `set('pipeline', O2)` recomputes optimized and everything after it, and nothing before.

import { tk, type Pipeline } from '@go-go-golems/compiler-toolkit';
import { compile, type Project } from './project.ts';
import { optimizer, PIPELINES, r0, type PassStep, type OptimizeOptions } from './passes/pipelines.ts';
import { emit, image, listing, select } from './backend/index.ts';

/** The pipeline stage holds a toolkit definition. Decode external names at the caller.
 * Each r0 owns its replay state. Changing the project drops it, changing the pipeline reuses a prefix. */
export function compiler<E = undefined>(
  project: Project,
  pipeline: Pipeline = r0,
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
    summary: 'Supply a pipeline. Derive a preset to edit individual occurrences.',
    detail: 'Named pipelines: ' + [...PIPELINES.keys()].join(', '),
    examples: ["O1.derive('trial').use(p => p.steps().get('4:fold').disable())"],
  }));
  graph.stages().get('r0').output('Initial Typed IR').doc({ summary: 'Parse, type-check and lift the project before optimization.' });
  graph.stages().get('optimizer').doc({ summary: 'Keep pass checkpoints for this initial module across pipeline edits.' });
  graph.stages().get('optimized').output('Optimized Typed IR').doc({
    summary: 'Replay the unchanged pass prefix and run the remaining passes on a copy.',
    detail: 'Inspect module, steps, reused and executed together.',
  });
  graph.stages().get('rv32').output('RV32 IR').doc({ summary: 'Select instructions with virtual registers.' });
  graph.stages().get('machine').doc({ summary: 'Allocate registers and emit machine instructions per function.' });
  graph.stages().get('image').output('RV32 image').doc({ summary: 'Assemble emitted functions with their call signatures.' });
  graph.stages().get('listing').output('Disassembly').doc({ summary: 'Disassemble the image into annotated instructions.' });
  return graph;
}
export type { PassStep };
