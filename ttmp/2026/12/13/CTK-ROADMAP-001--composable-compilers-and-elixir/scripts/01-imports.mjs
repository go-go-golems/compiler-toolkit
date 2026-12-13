// Run from the repository root with workspace dependencies installed.
// Count local modules after TypeScript erasure, before bundling or tree shaking.
import { readFileSync, readdirSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join, dirname } from 'node:path'
import { parse } from 'acorn'

const root = 'apps/js/src'
const graph = new Map()
const hosts = new Map()
for (const path of readdirSync(root, { recursive: true }).sort()) {
  if (!path.endsWith('.ts')) continue
  const js = stripTypeScriptTypes(readFileSync(join(root, path), 'utf8'))
  const { body } = parse(js, { ecmaVersion: 'latest', sourceType: 'module' })
  const imports = body.filter(n => n.source).map(n => n.source.value)
  graph.set(path, new Set(imports.filter(x => x.startsWith('.')).map(x => join(dirname(path), x))))
  hosts.set(path, imports.filter(x => x.startsWith('node:')))
}

function reach(start) {
  const seen = new Set([start])
  for (const file of seen) for (const dep of graph.get(file)) seen.add(dep)
  return seen
}

function cycles() {
  const done = new Set()
  for (const path of graph.keys()) {
    if (done.has(path)) continue
    const component = [...reach(path)].filter(x => reach(x).has(path))
    component.forEach(x => done.add(x))
    if (component.length > 1) console.log('cycle', ...component.sort())
  }
}

console.log('TypeScript files', graph.size)
for (const entry of ['index.ts', 'browser.ts', 'whole.ts', 'rtq/check.ts']) {
  const set = reach(entry)
  console.log(entry, set.size, 'local files')
  for (const file of set) if (hosts.get(file).length) console.log(' ', file, ...hosts.get(file))
}
cycles()
console.log('Simulation only. Omit checker dependencies on heap and extern implementations.')
for (const dep of ['rtq/heap.ts', 'rtq/externs.ts']) graph.get('rtq/check.ts').delete(dep)
console.log('rtq/check.ts', reach('rtq/check.ts').size, 'local files')
cycles()
