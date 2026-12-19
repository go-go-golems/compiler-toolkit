import { build } from 'esbuild'
await build({
  entryPoints: ['os/check.ts'],
  outfile: 'dist/check-os.cjs',
  platform: 'node',
  bundle: true,
  conditions: ['ctk-source'],
  nodePaths: ['node_modules'],
})
await import('../dist/check-os.cjs')
