import { Heap, Session, World } from '@go-go-golems/ctk-common-lisp'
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
assert.equal(createHash('sha256').update(manifest).digest('hex'), '2f5991856a3213eca031bb8cd89560be612d3e729dbe6ed14b84e426fa0223e6')
const reviewed = new Map()
for (const line of manifest.trimEnd().split('\n').slice(1)) {
  const [id, group] = line.split('\t')
  assert(!old.has(id) && !reviewed.has(id) && chapter.has(id), id)
  reviewed.set(id, group)
}
assert.equal(reviewed.size, 509)
const approved = new Set([...old.keys(), ...reviewed.keys()])
const { rows, aux, sources } = read(approved, { driver, mode: 'numbers', timeout, extraSources: ['auxiliary/division-aux.lsp'] })
// Classify the entire archived chapter. These residual categories never
// authorize a body. Only the reviewed manifest and prior suites do so.
function residual(id, printed, row) {
  if (row.origin !== 'original') return 'generated-or-unlocated'
  if (/\(LOOP\b/.test(printed)) return 'loop-body'
  if (/random/.test(row.file)) return 'random-state'
  if (/CHECK-TYPE-(?:ERROR|PREDICATE)/.test(row.mentions)) return 'universe-helper'
  if (/^F?(?:FLOOR|ROUND|TRUNCATE|CEILING)\.|^COMPARE-RATIONALS\./.test(id)) return 'random-loop-helper'
  if (/^(?:MAX|MIN|[<>=/]+)\./.test(id)) return 'comparison-loop-helper'
  if (row.mentions === 'FLOAT-BINARY-SEARCH') return 'search-loop-helper'
  if (printed.includes('(COMPILE ')) return 'compile'
  if (printed.includes('(MAKE-ARRAY ')) return 'array'
  if (printed.includes('(FIND-CLASS ')) return 'class-object'
  if (/\((?:EVERY|SOME|NOTEVERY|REMOVE-IF(?:-NOT)?|REMOVE-DUPLICATES|CONCATENATE) /.test(printed)) return 'sequence'
  assert.fail('review unclassified identity ' + id)
}
const seen = new Set()
const entries = []
for (const [id, file, raw, printed, , checked] of rows) {
  if (!approved.has(id)) {
    assert.equal(checked, '')
    if (chapter.has(id)) {
      const row = chapter.get(id)
      console.log(['OUTSIDE', id, row.origin, row.file, row.mentions, residual(id, printed, row)].join('\t'))
    }
    continue
  }
  assert(!seen.has(id) && raw && file.startsWith('numbers/'), id)
  seen.add(id)
  const [verified, ...expected] = checked.split(' ')
  assert.equal(verified, 'checked', id)
  if (old.has(id)) assert.deepEqual(expected, old.get(id).packet, id)
  const group = old.get(id)?.suite ?? reviewed.get(id)
  const body = Buffer.from(raw, 'latin1').toString('utf8')
  entries.push({ id, file, group, body, printed, expected })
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
    if (outcome === 'execution' && /unbound (?:variable|function)/.test(detail)) outcome = 'missing-binding'
  } finally { session.close() }
  const results = groups[group] ??= {}
  results[outcome] = (results[outcome] ?? 0) + 1
  if (outcome !== 'match') failures.push(id)
  console.log(['RESULT', id, group, fixture.join(',') || '-', outcome, detail,
    JSON.stringify(expected), JSON.stringify(actual ?? null)].join('\t'))
}
console.log('SUMMARY', JSON.stringify({ reviewed: entries.length, matched: entries.length - failures.length, groups }))

// One independent witness per invocation of the permissive division helper.
// The original helper accepts ordinary completion too, so it cannot establish
// which condition the arithmetic primitive signaled.
function controls() {
  const session = new Session(new World(new Heap({ stress: true, verify: true })))
  const check = (source, want) => assert.deepEqual(observe(session, session.evaluate(source, 'control')), want, source)
  try {
    const h = session.world.heap
    const tokens = h.scope(keep => observe(session, [
      keep(h.float(-0, 'single')), keep(h.float(1.5, 'double')),
      keep(h.float(2 ** -149, 'single')), keep(h.float(Number.MIN_VALUE, 'double')),
      keep(h.ratio(1n, 3n)), keep(h.complex(keep(h.ratio(-1n, 2n)), h.integer(7n))),
      keep(h.allocate('vector', [h.integer(1n), keep(h.float(-0, 'double'))])),
    ]))
    assert.deepEqual(tokens, ['F24:-1:0:0', 'F53:1:3:-1', 'F24:1:1:-149', 'F53:1:1:-1074',
      '1/3', '#C(-1/2,7)', '#(1,F53:-1:0:0)'])
    console.log('VM-WIRE', tokens.join(' '))
    session.evaluate(`
      (defun check-division (&rest operands)
        (let ((cleaned nil))
          (handler-case
            (handler-case
              (unwind-protect (progn (apply #'/ operands) :missed)
                (setq cleaned t))
              (type-error () :wrong))
            (division-by-zero (c)
              (values (type-of c)
                      (eq (arithmetic-error-operation c) '/)
                      (equal (arithmetic-error-operands c) operands)
                      cleaned)))))`, 'check-division')
    check('(check-division 1 2)', [':MISSED'])
    check("(check-division 'a 1)", [':WRONG'])
    const calls = entries.filter(x => x.group === 'zero-divisor')
    assert.equal(calls.length, 7)
    const witnesses = calls.map(x => x.body.replace('divide-by-zero-test', 'check-division'))
    for (const args of ['2/3 0', '2.5d0 0', '#C(2 3) 0']) witnesses.push('(check-division ' + args + ')')
    for (const call of witnesses) check(call, ['DIVISION-BY-ZERO', 'T', 'T', 'T'])
    console.log('DIVISION', witnesses.length, 'signals, normal and wrong-type controls passed')
  } finally { session.close() }
}
controls()
assert.deepEqual(failures, [])
