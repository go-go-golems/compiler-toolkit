import assert from 'node:assert/strict'
import { registry } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

const args = process.argv.slice(2)
const { previous, read } = registry(args)
const objects = new Map([...previous].filter(([, row]) => row.chapter === 'objects'))
assert.equal(objects.size, 805)
for (const [id, record] of objects) assert.equal(record.state, 'pending', id)
const mode = args[4]
const timeout = 10 * 60_000 // Same upper bound as the Gate job.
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
