import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { Session } from '@go-go-golems/ctk-common-lisp'
import assert from 'node:assert/strict'
import { registry, observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

const { previous, read } = registry(process.argv.slice(2))
const selected = new Map([...previous].filter(([, r]) =>
  r.chapter === 'conditions' || r.mentions.split(',').includes('SIGNALS-ERROR')))
assert.equal(selected.size, 3450)
const originals = new Map([...selected].filter(([, r]) => r.origin === 'original' && r.state === 'pending'))
const source = raw => Buffer.from(raw, 'latin1').toString('utf8')

const reviewed = readFileSync(new URL('./03-ansi-reviewed.tsv', import.meta.url), 'utf8').trimEnd().split('\n').slice(1)
const approved = new Map()
for (const line of reviewed) {
  const [id, cohort, requested] = line.split('\t')
  assert(!approved.has(id) && originals.has(id), id)
  assert.equal(cohort, originals.get(id).chapter === 'conditions' ? 'conditions' : 'signals', id)
  approved.set(id, { cohort, requested })
}
assert.equal(approved.size, 866)
const classes = 'conditions/define-condition.lsp', handlers = 'conditions/handler-bind.lsp'
// SBCL --disable-debugger intercepts explicit debugger entry before *debugger-hook*.
// Keep that hook enabled for all other tests. Both processes have closed stdin.
const hooks = new Set(['INVOKE-DEBUGGER.1', 'INVOKE-DEBUGGER.ERROR.3', 'INVOKE-DEBUGGER.ERROR.4', 'INVOKE-DEBUGGER.ERROR.5'])
const ordinary = new Set(approved.keys())
for (const id of hooks) assert(ordinary.delete(id), id)
const driver = fileURLToPath(new URL('./03-ansi-reference.lisp', import.meta.url))
const timeout = 10 * 60_000 // 87-ansi-recovery.ts Gate timeout
const special = read(hooks, { driver, mode: 'hook', timeout })
const { rows, aux, sources } = read(ordinary, { extraSources: [classes, handlers], driver, mode: 'ordinary', timeout })
for (const [index, row] of rows.entries()) {
  assert.equal(special.rows[index][0], row[0])
  if (hooks.has(row[0])) {
    assert.equal(row[5], '')
    rows[index] = special.rows[index]
  } else assert.equal(special.rows[index][5], '')
}
const seen = new Set()
for (const [id, file, raw, printed, tags, checked] of rows) {
  if (!approved.has(id)) { assert.equal(checked, ''); continue }
  assert(raw && file.startsWith(originals.get(id).chapter + '/'), id)
  assert(!seen.has(id), id)
  seen.add(id)
  assert(checked.startsWith('checked'), id)
  console.log('REFERENCE', id, checked)
}
assert.equal(seen.size, approved.size)
console.log('SBCL', seen.size)
