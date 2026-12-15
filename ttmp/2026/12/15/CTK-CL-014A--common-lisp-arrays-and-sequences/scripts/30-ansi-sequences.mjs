import { Session } from '@go-go-golems/ctk-common-lisp'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { registry, observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

const inputs = process.argv.slice(2)
const { previous, read } = registry(inputs)
const [recovery, numbers] = inputs.slice(4)
const old = new Map()
for (const file of [join(recovery, 'sources/ansi-vm-cl011.tsv'), join(recovery, 'sources/ansi-vm-cl013.tsv'),
                    join(numbers, 'sources/numbers-results.tsv')]) {
  for (const row of readFileSync(file, 'utf8').trimEnd().split('\n').slice(1)) {
    const fields = row.split('\t'), id = fields[0], packet = JSON.parse(fields[fields.length - 1])
    if (old.has(id)) assert.deepEqual(packet, old.get(id), id)
    old.set(id, packet)
  }
}
assert.equal(old.size, 2175)
const chapters = new Map([...previous].filter(([, row]) => ['arrays', 'sequences'].includes(row.chapter)))
for (const [name, count] of [['arrays', 1356], ['sequences', 3287]]) {
  const chapter = [...chapters].filter(([, row]) => row.chapter === name)
  assert.equal(chapter.length, count)
  console.log('CHAPTER', name, count, 'previously matched', chapter.filter(([id]) => old.has(id)).length)
}
const driver = fileURLToPath(new URL('./30-reference.lisp', import.meta.url))
const timeout = 10 * 60_000 // same as the Gate suite

// The source audit is a closed list. Adding ordinary compiler capabilities
// does not approve any previously excluded test for execution.
const manifest = readFileSync(new URL('./30-reviewed.tsv', import.meta.url), 'utf8')
assert.equal(createHash('sha256').update(manifest).digest('hex'), '52ac2a5e14c7c43e571ddb8614028184da67de04840b31618213b115212c0448')
const review = new Map(manifest.trimEnd().split('\n').slice(1).map(line => line.split('\t')))
assert.deepEqual(new Set(review.keys()), new Set(chapters.keys()))
const approved = new Set([...review.keys()].filter(id => review.get(id) === 'execute'))
assert.equal(approved.size, 3644)
const previousNames = [...chapters.keys()].filter(id => old.has(id))
assert.equal(previousNames.length, 98)
for (const id of previousNames) assert(approved.has(id), id)

const { rows, aux, sources } = read(approved, {
  driver, mode: 'arrays', timeout, extraSources: ['arrays/vector-push.lsp', 'arrays/vector-push-extend.lsp'],
})
const entries = [], seen = new Set()
for (const [id, file, raw, printed, tags, checked] of rows) {
  if (!approved.has(id)) {
    assert.equal(checked, '')
    if (chapters.has(id)) {
      const row = chapters.get(id)
      console.log(['OUTSIDE', id, row.chapter, row.origin, row.file, row.mentions, review.get(id)].join('\t'))
    }
    continue
  }
  assert(!seen.has(id) && raw && file === chapters.get(id).file, id)
  seen.add(id)
  const [verified, ...expected] = checked.split(' ')
  assert.equal(verified, 'checked', id)
  if (old.has(id)) assert.deepEqual(expected, old.get(id), id)
  const body = Buffer.from(raw, 'latin1').toString('utf8')
  entries.push({ id, file, body, printed, expected })
  console.log(['SBCL', id, old.has(id) ? 'prior' : 'new', JSON.stringify(expected)].join('\t'))
}
assert.deepEqual(seen, approved)
console.log('REFERENCE', entries.length, 'prior', previousNames.length)
