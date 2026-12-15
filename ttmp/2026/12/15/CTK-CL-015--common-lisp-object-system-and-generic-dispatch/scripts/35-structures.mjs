// Reuse CL-014D's expansion proof and the original, pinned inputs. Register
// the chapter independently in the VM with the actual producer macros.
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { registry } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'
import { fixtureFiles, fixtureSession, prepare, compare } from './32-vm.mjs'

const args = process.argv.slice(2)
const { previous, read } = registry(args)
const prior = new Map(), additions = new Set()
for (const file of ['21-results.tsv', '40-results.tsv']) {
  const lines = readFileSync(resolve(args[4], 'sources', file), 'utf8').trimEnd().split('\n')
  for (const line of lines.slice(1)) {
    const [id, chapter, history, , outcome, detail, expected, actual] = line.split('\t')
    if (chapter !== 'structures') continue
    if (history === 'upstream-only') {
      assert.equal(outcome, '*UNIVERSE* unavailable')
      assert.equal(actual, 'null')
      additions.add(id)
    } else {
      assert.equal(outcome, 'match')
      assert.equal(expected, actual)
    }
    assert(!prior.has(id), id)
    prior.set(id, { detail, expected: JSON.parse(expected) })
  }
}
assert.equal(additions.size, 93)
const structures = new Map([...previous].filter(([, r]) => r.chapter === 'structures'))
const originals = new Set([...structures].filter(([, r]) => r.origin === 'original').map(([id]) => id))
assert.equal(originals.size, 115)
for (const id of originals) if (!prior.has(id)) additions.add(id)
assert.equal(additions.size, 95)
const paths = ['structures/structure-00.lsp', ...new Set([...originals].map(id => structures.get(id).file))]
const loader = 'structures/load.lsp'
const inputs = read(originals, {
  driver: resolve(args[4], 'scripts/21-reference.lisp'), mode: 'review',
  extraSources: [...fixtureFiles, loader, ...paths], timeout: 10 * 60_000,
})
const entries = []
for (const [id, file, raw, printed, , direct, site, , generated] of inputs.rows) {
  if (!structures.has(id)) continue
  assert.equal(structures.get(id).state, 'pending')
  const literal = originals.has(id)
  if (literal) {
    assert(raw && file === structures.get(id).file && !generated, id)
  } else {
    assert(!raw && !direct && generated && site, id)
    const sha = createHash('sha256').update(printed).digest('hex')
    assert.equal(prior.get(id).detail, 'form-sha256=' + sha)
  }
  assert.equal(printed.includes('*UNIVERSE*'), additions.has(id), id)
  const [status, ...expected] = (literal ? direct : generated).split(' ')
  assert.equal(status, 'checked', id)
  if (prior.has(id)) assert.deepEqual(expected, prior.get(id).expected, id)
  entries.push({ id, site: site || file, expected, history: additions.has(id) ? 'new' : 'prior' })
}
assert.deepEqual(entries.map(e => e.id), [...structures.keys()])
assert.equal(entries.length, 1394)
console.log('REFERENCE', entries.length, 'NEW', additions.size)

const s = fixtureSession()
try {
  const load = prepare(s, inputs)
  load('auxiliary/ansi-aux.lsp', [696, 699], [749, 752], [811, 824])
  const files = [...inputs.sources.get(loader).matchAll(/^\s*\(load "([^"]+)"\)/gm)].map(m => 'structures/' + m[1])
  assert.deepEqual(files, paths)
  const errors = []
  for (const file of files) {
    // The only read-time call is #.(ash 1 32) in structures-02.lsp:482.
    if (file === 'structures/structures-02.lsp') s.readEval()
    s.output(msg => errors.push([file, msg]))
    try { load(file) } finally { s.readEval(false); s.output() }
  }
  compare(s, 'structures', entries, errors)
} finally { s.close() }
