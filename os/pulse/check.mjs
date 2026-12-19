import { build } from 'esbuild'
await build({
  entryPoints: ['check.ts'],
  outfile: 'dist/check.cjs',
  platform: 'node',
  bundle: true,
  conditions: ['ctk-source'],
  nodePaths: ['node_modules'],
})
await import('./dist/check.cjs')
