import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { registry, observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

const inputs = process.argv.slice(2)
const { previous, read } = registry(inputs)
const recovery = inputs[4]
const chapter = new Map([...previous].filter(([, x]) => x.chapter === 'numbers'))
const old = new Map()
for (const [suite, count] of [['cl011', 64], ['cl013', 90]]) {
  const rows = readFileSync(join(recovery, 'sources/ansi-vm-' + suite + '.tsv'), 'utf8').trimEnd().split('\n').slice(1)
  let n = 0
  for (const row of rows) {
    const fields = row.split('\t'), id = fields[0]
    if (!chapter.has(id)) continue
    assert(!old.has(id), id)
    old.set(id, { suite, packet: JSON.parse(fields[fields.length - 1]) })
    n++
  }
  assert.equal(n, count)
}
assert.equal(chapter.size, 1443)
assert.equal([...chapter.values()].filter(x => x.origin === 'original').length, 1437)
const driver = fileURLToPath(new URL('./30-reference.lisp', import.meta.url))
const timeout = 10 * 60_000 // same as the Gate suite

const { rows } = read(new Set(old.keys()), { driver, mode: 'baseline', timeout })
const seen = new Set()
for (const [id, file, raw, printed, tags, checked] of rows) {
  if (!chapter.has(id)) continue
  if (!old.has(id)) {
    assert.equal(checked, '')
    console.log('CANDIDATE', JSON.stringify([id, file, Buffer.from(raw, 'latin1').toString('utf8'), printed, tags]))
    continue
  }
  assert(!seen.has(id) && raw && file.startsWith('numbers/'), id)
  seen.add(id)
  const [verified, ...packet] = checked.split(' ')
  assert.equal(verified, 'checked', id)
  assert.deepEqual(packet, old.get(id).packet, id)
}
assert.equal(seen.size, old.size)
const view = new DataView(new ArrayBuffer(8))
view.setFloat64(0, -0)
assert.equal(view.getBigUint64(0), 1n << 63n)
view.setFloat32(0, 1.5)
assert.equal(view.getUint32(0), 0x3fc00000)
console.log('BASELINE', old.size, 'and DataView single/double probe passed')
