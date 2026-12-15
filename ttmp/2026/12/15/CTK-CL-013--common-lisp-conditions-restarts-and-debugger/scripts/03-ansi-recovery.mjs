import assert from 'node:assert/strict'
import { registry, observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

const { previous, read } = registry(process.argv.slice(2))
const selected = new Map([...previous].filter(([, r]) =>
  r.chapter === 'conditions' || r.mentions.split(',').includes('SIGNALS-ERROR')))
assert.equal(selected.size, 3450)
const originals = new Map([...selected].filter(([, r]) => r.origin === 'original' && r.state === 'pending'))
const source = raw => Buffer.from(raw, 'latin1').toString('utf8')

const { rows } = read(new Set())
console.log('Original body count', originals.size)
for (const [id, file, raw, printed, tags, checked] of rows) {
  assert.equal(checked, '')
  if (originals.has(id)) console.log('FORM', JSON.stringify([id, file, source(raw), printed, tags]))
}
