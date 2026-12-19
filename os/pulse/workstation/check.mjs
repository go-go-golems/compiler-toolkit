import { build } from 'esbuild'
import assert from 'node:assert/strict'
const output = await build({
  entryPoints: ['workstation/main.tsx'],
  metafile: true,
  nodePaths: ['node_modules'],
  write: false,
  bundle: true,
  jsx: 'automatic',
  conditions: ['ctk-source'],
})
for (const [file, m] of Object.entries(output.metafile.inputs))
  if (file.startsWith('workstation/apps/')) {
    for (const { path } of m.imports)
      assert(
        !/^workstation\/(?!apps\/|sdk\.|public\.)/.test(path),
        file + ' imported ' + path,
      )
  }
await build({
  stdin: {
    contents: `
    import {compileHosted} from './ctk-js-wasm/compile'
    import {checkExamples} from './workstation/check'
    checkExamples(compileHosted)
  `,
    resolveDir: process.cwd(),
  },
  platform: 'browser',
  format: 'cjs',
  nodePaths: ['node_modules'],
  bundle: true,
  outfile: 'workstation/dist/check.cjs',
  conditions: ['ctk-source'],
})
await import('./dist/check.cjs')
