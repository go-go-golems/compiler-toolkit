import { documentPage } from './document.mjs'
await documentPage({
  name: 'pulse',
  title: 'Pulse / Audio workbench',
  entry: 'app.tsx',
  styles: ['pulse.css'],
  hosted: 'slop',
  slopRuntime: true,
  workers: {
    evaluator: 'eval.worker.ts',
    author: 'author.worker.ts',
    compiler: 'pulse/compiler-ctk.worker.mjs',
    processor: 'pulse/processor.worklet.mjs',
  },
})
