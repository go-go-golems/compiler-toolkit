import { exercise, fixtureFiles } from './32-vm.mjs'
import { chapter, run } from './33-class-suite.mjs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { registry } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

const args = process.argv.slice(2)
const { previous, read } = registry(args)
const objects = new Map([...previous].filter(([, row]) => row.chapter === 'objects'))
assert.equal(objects.size, 805)
for (const [id, record] of objects) assert.equal(record.state, 'pending', id)
const mode = args[4]
const timeout = 10 * 60_000 // Same upper bound as the Gate job.
if (mode === 'object-fixtures') {
  exercise(read(new Set(), { timeout, extraSources: fixtureFiles }))
  process.exit(0)
}
if (mode === 'object-catalog') {
  const { rows } = read(new Set(), { timeout })
  const origins = {}
  const seen = new Set()
  for (const [id, file, raw, printed, tags, checked] of rows) {
    assert.equal(checked, '')
    if (!objects.has(id)) continue
    const { origin } = objects.get(id)
    assert(!seen.has(id))
    seen.add(id)
    assert.equal(origin === 'original', !!raw, id)
    origins[origin] = (origins[origin] ?? 0) + 1
    console.log(['CATALOG', id, origin, file, tags, JSON.stringify(printed)].join('\t'))
  }
  assert.deepEqual(seen, new Set(objects.keys()))
  console.log('INVENTORY', JSON.stringify(origins))
  process.exit(0)
}

const here = name => fileURLToPath(new URL(name, import.meta.url))
const reviewed = readFileSync(here('31-approved.txt'), 'utf8')
assert.equal(createHash('sha256').update(reviewed).digest('hex'), '318d1d49b6ea6532e7651cbae26a4456fe47a6827551469408736ba500b9b7d5')
const names = reviewed.trimEnd().split('\n')
assert.deepEqual(names, [...objects.keys()])
const inputs = read(new Set(), { extraSources: chapter(objects), driver: here('31-reference.lisp'), mode: 'review', timeout })
const entries = []
const unavailable = []
for (const [id, file, raw, , , unused, site, archive, observed] of inputs.rows) {
  assert.equal(unused, '')
  if (!objects.has(id)) {
    assert.equal(site, undefined)
    continue
  }
  const record = objects.get(id)
  assert.equal(!!raw, record.origin === 'original', id)
  assert(site, id)
  if (raw) assert(file === record.file && site === file, id)
  const expected = archive ? archive.split(' ') : []
  const [status, ...actual] = observed.split(' ')
  if (status === 'checked') {
    assert.deepEqual(actual, expected, id)
    console.log(['SBCL', id, site, JSON.stringify(expected)].join('\t'))
  } else {
    unavailable.push(id)
    console.log(['UNAVAILABLE', id, site, JSON.stringify(expected), JSON.stringify(observed)].join('\t'))
  }
  entries.push({ id, site, expected })
}
assert.deepEqual(entries.map(x => x.id), names)
console.log('REFERENCE', entries.length - unavailable.length, 'MISSES', unavailable.length)
assert.deepEqual(unavailable, [])
if (mode === 'ansi-objects') run(inputs, entries)
else assert.equal(mode, 'object-reference')
