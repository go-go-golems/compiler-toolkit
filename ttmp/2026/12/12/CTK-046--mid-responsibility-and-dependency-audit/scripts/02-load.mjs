// Run one entry per fresh Node process from the repository root. No source edits.
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { deepStrictEqual } from 'node:assert'

const mid = '@go-go-golems/ctk-mid'
const local = p => pathToFileURL(resolve(p)).href
const decoder = local('apps/wasm/src/binary.ts')
const entries = {
  root: mid, profile: mid + '/profile', definition: local('packages/mid/src/ir.ts'),
  backend: local('packages/backend/src/compile.ts'), decoder, focused: decoder,
}
const key = process.argv[2]
if (!key) {
  const rows = ['entry\tMid_files\tpaths_under_packages_mid_src']
  let baseline
  for (const name of Object.keys(entries)) {
    const result = JSON.parse(execFileSync(process.execPath,
      ['--conditions=ctk-source', process.argv[1], name], { encoding: 'utf8' }))
    const {files, decoded} = result
    if (name === 'decoder') baseline = decoded
    if (name === 'focused') deepStrictEqual(decoded, baseline)
    rows.push([name, files.length, files.join(',')].join('\t'))
    console.log(name, files.length)
  }
  console.log(process.version, 'matched decoder output:', JSON.stringify(baseline))
  writeFileSync(new URL('../sources/load.tsv', import.meta.url), rows.join('\n') + '\n')
} else {
  const files = new Set()
  const prefix = local('packages/mid/src') + '/'
  registerHooks({load(url, context, next) {
    const result = next(url, context)
    if (url.startsWith(prefix)) files.add(url.slice(prefix.length))
    if (key === 'focused' && url === prefix + 'index.ts') {
      return {...result, source: "export * from './opcodes.ts'; export * from './module.ts'; export * from './simd.ts';"}
    }
    return result
  }})
  const mod = await import(entries[key])
  // A module with one function of type [] -> [i32], returning i32.const 42.
  const decoded = entries[key] === decoder ? mod.decode(Uint8Array.from([
    0,97,115,109,1,0,0,0, 1,5,1,96,0,1,127, 3,2,1,0, 10,6,1,4,0,65,42,11
  ])) : undefined
  console.log(JSON.stringify({files: [...files].sort(), decoded}))
}
