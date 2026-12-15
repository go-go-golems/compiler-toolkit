import { createHash } from 'node:crypto'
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

const manifest = readFileSync(new URL('./03-ansi-reviewed.tsv', import.meta.url), 'utf8')
// Never authorize a replacement body just because the number of IDs did not change.
assert.equal(createHash('sha256').update(manifest).digest('hex'),
  'f177cf4aa05defde2f3853a100d78a1386511448e1313d6b698db2405b849dd1')
const reviewed = manifest.trimEnd().split('\n').slice(1)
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

const helper = readFileSync(new URL('./03-ansi-helper.lisp', import.meta.url), 'utf8')
const declarations = sources.get(classes).split(/\n(?=\S)|\n\n/)
const fixtures = new Map()
for (const form of declarations) {
  const match = form.match(/^\(define-condition-with-tests condition-(\d+[abc]?) /)
  if (match) fixtures.set(match[1], form.replace('define-condition-with-tests', 'define-condition'))
}
function definition(text, prefix) {
  const form = text.split('\n\n').find(x => x.startsWith(prefix))
  assert(form, prefix)
  return form
}
function setup(id, body, requested) {
  const forms = new Map()
  if (requested !== '-') forms.set('signals-error-specialized', helper)
  if (id === 'HANDLER-BIND.7' || id === 'HANDLER-BIND.8')
    forms.set('handler-fn', definition(sources.get(handlers), '(defun handler-bind.7-handler-fn '))
  if (/\b(?:EQT|EQLT|NOTNOT)\b/.test(body)) {
    forms.set('notnot', aux.match(/^\(defun notnot .*$/mi)[0])
    if (body.includes('(NOTNOT-MV '))
      forms.set('notnot-mv', definition(aux, '(defun notnot-mv-fn ') + '\n' + definition(aux, '(defmacro notnot-mv '))
    for (const name of ['eqt', 'eqlt']) {
      if (body.includes('(' + name.toUpperCase() + ' ')) forms.set(name, definition(aux, '(defun ' + name + ' '))
    }
  }
  const number = id.match(/^CONDITION-(\d+)-/)?.[1]
  if (number) {
    const deps = {21: ['4'], 22: ['4'], 23: ['5'], 24: ['5'], 25: ['25a', '25b'], 26: ['26a', '26b', '26c']}
    if (number === '8' || number === '20')
      forms.set('special-counters', sources.get(classes).match(new RegExp('^\\(defparameter \\*condition-' + number + '.*$', 'gm')).join('\n'))
    if (number === '17') forms.set('report', definition(sources.get(classes), '(defun condition-17-report '))
    const names = number === '27' ? ['27a', '27b'] : [...deps[number] ?? [], number]
    for (const n of names) {
      assert(fixtures.has(n), 'Missing fixture ' + n)
      forms.set('define-condition-' + n, fixtures.get(n))
    }
  }
  return forms
}

// These probes verify the VM-side adapter independently. None is an ANSI case.
const controls = [
  ["(signals-error (error 'type-error :datum 'x :expected-type 'integer) type-error)", ['T']],
  ["(signals-error (error 'type-error :datum 1 :expected-type 'integer) type-error)", ['NIL']],
  ["(signals-error (error 'unbound-variable :name 'x) unbound-variable :name x)", ['T']],
  ["(signals-error (error 'undefined-function :name 'x) undefined-function :name y)", ['NIL']],
  ["(handler-case (signals-error (error 'simple-error) type-error) (simple-error () :other))", [':OTHER']],
  ["(signals-error (values t 42) program-error)", ['NIL', 'T', '42']],
]
const check = new Session()
try {
  check.evaluate(helper, 'signals-error-specialized')
  for (const [code, want] of controls) assert.deepEqual(observe(check, check.evaluate(code, 'control')), want, code)
} finally { check.close() }
console.log('CONTROLS', controls.length)

const seen = new Set(), failures = [], groups = {}
for (const [id, file, raw, printed, , checked] of rows) {
  if (!approved.has(id)) { assert.equal(checked, ''); continue }
  assert(raw && file.startsWith(originals.get(id).chapter + '/'), id)
  assert(!seen.has(id), id)
  seen.add(id)
  const [verified, ...expected] = checked.split(' ')
  assert.equal(verified, 'checked', id)
  const { cohort, requested } = approved.get(id)
  if (requested !== '-') {
    assert(printed.startsWith('(SIGNALS-ERROR '), id)
    const tail = printed.match(/ ([A-Z-]+)( :NAME [A-Z-]+)?\)$/)
    assert.equal(tail?.[1], requested, id)
    assert.equal(Boolean(tail[2]), requested === 'UNDEFINED-FUNCTION', id)
    assert.deepEqual(expected, ['T'], id)
  }
  const fixtures = setup(id, printed, requested)
  const session = new Session()
  let outcome = 'setup', detail
  try {
    for (const [name, code] of fixtures) session.evaluate(code, name)
    outcome = 'execution'
    const packet = session.evaluate(source(raw), file + '#' + id)
    outcome = 'observation'
    const actual = observe(session, packet)
    console.log('PACKET\t' + id + '\t' + JSON.stringify(actual))
    if (JSON.stringify(actual) === JSON.stringify(expected)) outcome = 'match'
    else { outcome = 'disagreement'; detail = JSON.stringify(actual) }
  } catch (e) {
    detail = e.message.replace(/\s+/g, ' ')
  } finally { session.close() }
  const key = cohort + '/' + requested
  const group = groups[key] ??= {}
  group[outcome] = (group[outcome] ?? 0) + 1
  if (outcome !== 'match') failures.push(id)
  console.log(['RESULT', id, cohort, requested, [...fixtures.keys()].join(',') || '-', outcome, detail ?? '-'].join('\t'))
}
assert.equal(seen.size, approved.size)
console.log('SUMMARY', JSON.stringify({ reviewed: approved.size, matched: seen.size - failures.length, groups }))
assert.deepEqual(failures, [])
