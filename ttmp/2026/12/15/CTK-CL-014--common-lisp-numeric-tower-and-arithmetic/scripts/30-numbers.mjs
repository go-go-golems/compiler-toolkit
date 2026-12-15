import { Session } from '@go-go-golems/ctk-common-lisp'
import { createHash } from 'node:crypto'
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

const manifest = readFileSync(new URL('./30-reviewed.tsv', import.meta.url), 'utf8')
assert.equal(createHash('sha256').update(manifest).digest('hex'), '2b290e8eafd9102ab262caf5fe0c30338c28d2ace3163aac92a88e2afd43a00d')
const reviewed = new Map()
for (const line of manifest.trimEnd().split('\n').slice(1)) {
  const [id, group] = line.split('\t')
  assert(!old.has(id) && !reviewed.has(id) && chapter.has(id), id)
  reviewed.set(id, group)
}
assert.equal(reviewed.size, 506)
const approved = new Set([...old.keys(), ...reviewed.keys()])
const { rows, aux, sources } = read(approved, { driver, mode: 'numbers', timeout, extraSources: ['auxiliary/division-aux.lsp'] })
const seen = new Set()
const entries = []
for (const [id, file, raw, printed, tags, checked] of rows) {
  if (!approved.has(id)) { assert.equal(checked, ''); continue }
  assert(!seen.has(id) && raw && file.startsWith('numbers/'), id)
  seen.add(id)
  const [verified, ...expected] = checked.split(' ')
  assert.equal(verified, 'checked', id)
  if (old.has(id)) assert.deepEqual(expected, old.get(id).packet, id)
  const group = old.get(id)?.suite ?? reviewed.get(id)
  const body = Buffer.from(raw, 'latin1').toString('utf8')
  entries.push({ id, file, group, body, printed, tags, expected })
  console.log(['SBCL', id, group, JSON.stringify(expected)].join('\t'))
}
assert.deepEqual(seen, approved)
console.log('REFERENCE', entries.length)

// Use only reviewed definitions from the pinned archive. This archive also
// contains a commented-out APPROX= with a different and much looser rule.
const helpers = new Map()
for (const definition of aux.split('\n\n')) {
  const name = definition.match(/^\(def(?:macro|un) (notnot|notnot-mv|notnot-mv-fn|eqlt|=t|expand-in-current-env) /)?.[1]
  if (name) helpers.set(name, definition)
}
helpers.set('approx=', aux.match(/^\(defun approx= \(x y &optional.*\n .*/m)[0])
helpers.set('zero-divisor', sources.get('auxiliary/division-aux.lsp').split('\n\n').find(x => x.trimStart().startsWith('(defun divide-by-zero-test ')))
helpers.set('signals-error-specialized', readFileSync(join(recovery, 'scripts/03-ansi-helper.lisp'), 'utf8'))
helpers.set('epsilon-specialized', readFileSync(new URL('./30-epsilon.lisp', import.meta.url), 'utf8'))

function setup({ printed, group }) {
  const ids = []
  if (printed.startsWith('(SIGNALS-ERROR ')) ids.push('signals-error-specialized')
  if (printed.includes('(NOTNOT ') || printed.includes('(EQLT ') || printed.includes('(=T ') || printed.includes('(QUOTE NOTNOT)'))
    ids.push('notnot')
  if (printed.includes('(NOTNOT-MV ')) ids.push('notnot-mv-fn', 'notnot-mv')
  if (printed.includes('(EQLT ')) ids.push('eqlt')
  if (printed.includes('(=T ')) ids.push('=t')
  if (printed.includes('(EXPAND-IN-CURRENT-ENV ')) ids.push('expand-in-current-env')
  if (printed.includes('(APPROX= ')) ids.push('epsilon-specialized', 'approx=')
  if (group === 'zero-divisor') ids.push('zero-divisor')
  return ids
}

const failures = [], groups = {}
for (const entry of entries) {
  const { id, file, body, group, expected } = entry
  const fixture = setup(entry)
  const session = new Session()
  let actual, outcome = 'setup', detail = '-'
  try {
    for (const name of fixture) {
      assert(helpers.get(name), name)
      session.evaluate(helpers.get(name), name)
    }
    outcome = 'execution'
    const words = session.evaluate(body, file + '#' + id)
    outcome = 'observation'
    actual = observe(session, words)
    outcome = actual.length === expected.length && actual.every((x, i) => x === expected[i]) ? 'match' : 'disagreement'
  } catch (error) {
    detail = error.message.replace(/\s+/g, ' ')
  } finally { session.close() }
  const results = groups[group] ??= {}
  results[outcome] = (results[outcome] ?? 0) + 1
  if (outcome !== 'match') failures.push(id)
  console.log(['RESULT', id, group, fixture.join(',') || '-', outcome, detail,
    JSON.stringify(expected), JSON.stringify(actual ?? null)].join('\t'))
}
console.log('SUMMARY', JSON.stringify({ reviewed: entries.length, matched: entries.length - failures.length, groups }))
assert.deepEqual(failures, [])
