import { documentPage } from '../document.mjs'
await documentPage({
  name: 'patchos',
  title: 'PatchOS / Service desktop',
  entry: 'os/main.tsx',
  styles: ['pulse.css', 'os/desktop.css'],
  hosted: 'patchos-slop',
  slopRuntime: true,
  workers: {
    author: 'os/author.worker.ts',
    evaluator: 'eval.worker.ts',
    aggregate: 'os/aggregate.worker.ts',
    frame: 'os/frame.worker.ts',
    score: 'os/score.worker.ts',
    compiler: 'os/compiler.worker.ts',
    processor: 'pulse/processor.worklet.mjs',
    ui: 'os/ui.worker.ts',
  },
})
