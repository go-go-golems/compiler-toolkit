import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { registry } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'
import { fixtureSession, fixtureFiles, compare, prepare } from './32-vm.mjs'

// Reviewed all 10 definition blocks and 28 literal DEFTEST forms.
// Digest checking, extraction, RT preparation and comparison are shared
// with the release registry. These observations never extend its ledger.
const { previous, read } = registry(process.argv.slice(2))
const site = 'objects/define-method-combination-long-form.lsp'
const inputs = read(new Set(), { extraSources: [...fixtureFiles, site], mode: 'review',
  driver: fileURLToPath(new URL('./21-reference.lisp', import.meta.url)), timeout: 10 * 60_000 })
const entries = inputs.rows[0][6].map(([id, archive, observed]) => {
  assert.equal(previous.has(id), false, id)
  const expected = archive ? archive.split(' ') : []
  assert.deepEqual(observed.split(' '), ['checked', ...expected], id)
  console.log('SBCL', id, JSON.stringify(expected))
  return { id, site, expected }
})
assert.equal(new Set(entries.map(e => e.id)).size, 28)
const s = fixtureSession()
try {
  const load = prepare(s, inputs)
  load('auxiliary/ansi-aux.lsp', [340, 343]) // SIGNALS-ERROR-ALWAYS in 06.3
  load(site)
  compare(s, 'supplemental-long', entries, [])
} finally { s.close() }
