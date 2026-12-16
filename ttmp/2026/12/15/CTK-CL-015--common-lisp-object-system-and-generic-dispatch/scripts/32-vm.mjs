import assert from 'node:assert/strict'
import { Session, memoryFiles } from '@go-go-golems/ctk-common-lisp'
import { memFS } from '@go-go-golems/ctk-run/wasi'
import { observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

export const fixtureFiles = [
  'rt-package.lsp', 'rt.lsp', 'cl-test-package.lsp', 'auxiliary/ansi-aux-macros.lsp',
  'cl-symbol-names.lsp', 'universe.lsp',
]

export function fixtureSession(files = {}) {
  return new Session().files(memoryFiles(memFS(files)))
}

export function prepare(s, { sources, aux }) {
  function load(file, ...regions) {
    const src = file === 'auxiliary/ansi-aux.lsp' ? aux : sources.get(file)
    assert(src, file)
    const text = regions.length ? regions.map(([a, b]) => src.split('\n').slice(a - 1, b).join('\n')).join('\n') : src
    const reader = s.source(text, file)
    let start = 0
    try {
      for (let form; (form = reader.read());) {
        start = form.start
        s.evaluate(form)
      }
    } catch (err) {
      console.log('SETUP', file, 'line', text.slice(0, start).split('\n').length, err.message)
      throw err
    } finally { reader.close() }
    console.log('PREPARED', file)
  }

  s.evaluate('(setq *default-pathname-defaults* #p"/")')
  load('rt-package.lsp')
  load('rt.lsp')
  s.evaluate('(in-package :cl-user)')
  load('cl-test-package.lsp')
  s.evaluate('(in-package :cl-test)')
  load('auxiliary/ansi-aux-macros.lsp')
  // Only the arithmetic ASH and 1- constants in universe.lsp:333-338
  // use reader evaluation during harness preparation.
  s.readEval()
  try { load('universe.lsp') } finally { s.readEval(false) }
  load('auxiliary/ansi-aux.lsp', [12, 32], [74, 95], [200, 205], [287, 338], [395, 402], [409, 412],
    [805, 809], [826, 857], [1188, 1189])
  load('cl-symbol-names.lsp')
  return load
}

export function exercise(inputs) {
  const s = fixtureSession()
  try {
    prepare(s, inputs)
    const values = s.evaluate(`
      (deftest ctk-packet (values 17 :object nil) 17 :object nil)
      (let ((entry (rt::get-entry 'ctk-packet)))
        (values (rt::name entry)
                (rt::equalp-with-case (multiple-value-list (eval (rt::form entry))) (rt::vals entry))
                (rt:do-test 'ctk-packet)))`)
    assert.deepEqual(observe(s, values), ['CTK-PACKET', 'T', 'CTK-PACKET'])
    console.log('FIXTURES', observe(s, s.evaluate(`
      (values (length *universe*) (length *mini-universe*) (length *built-in-classes*)
              (length *methods*) (length *random-states*))`)))
  } finally { s.close() }
}

export const message = error => error.message.replace(/\s+/g, ' ').trim()

export function compare(s, chapter, entries, errors) {
  for (const error of errors) console.log('SETUP', ...error)
  const ids = observe(s, s.evaluate('(values-list (mapcar (function rt::name) (cdr rt::*entries*)))'))
  console.log('REGISTRATION', ids.length, 'SETUP-FAILURES', errors.length)
  const groups = {}, failures = []
  const active = new Set(ids)
  // Use the upstream RT entry and its actual pending test form. Evaluate
  // exactly once. RT and the packet codec both see that result.
  s.evaluate(`
    (defun ctk-observe-entry (name)
      (let* ((entry (rt::get-entry name))
             (rt:*test* name)
             (rt::*in-test* t)
             (packet (multiple-value-list (eval (rt::form entry)))))
        (values-list (cons (rt::equalp-with-case packet (rt::vals entry)) packet))))`)
  for (const { id, site, expected, history = 'new', chapter: source = chapter, unbound } of entries) {
    let actual = null, detail = '-', outcome = 'registration'
    try {
      assert(active.has(id), 'missing registration')
      assert.match(id, /^[A-Z0-9.+/*-]+$/)
      const archived = s.evaluate("(values-list (rt::vals (rt::get-entry '" + id + ")))")
      assert.deepEqual(observe(s, archived), expected, 'VM and SBCL expected values disagree')
      outcome = 'execution'
      const [ok, ...values] = s.evaluate("(ctk-observe-entry '" + id + ')', id)
      outcome = 'observation'
      actual = observe(s, values)
      outcome = 'disagreement'
      assert.notEqual(ok, s.world.nil, 'RT comparison failed')
      assert.deepEqual(actual, expected, 'result packet differs')
      outcome = 'match'
    } catch (error) {
      detail = message(error)
      // One standard-symbol sweep has a measured, declining set of
      // unavailable functions. Only its independently predicted first
      // missing binding is an unpaired observation.
      if (unbound && outcome === 'execution' && detail.endsWith('unbound function ' + unbound[0])) {
        outcome = 'missing-binding'
        detail += ' (unavailable: ' + unbound.join(', ') + ')'
      } else failures.push(id)
    }
    if (unbound) assert.equal(outcome, 'missing-binding', id)
    groups[outcome] = (groups[outcome] ?? 0) + 1
    const status = outcome === 'missing-binding' ? 'upstream-only' : history
    console.log(['RESULT', id, source, status, site, outcome, detail, JSON.stringify(expected), JSON.stringify(actual)].join('\t'))
  }
  console.log('SUMMARY', JSON.stringify({ registrations: ids.length, setupErrors: errors.length, total: entries.length, groups }))
  assert.deepEqual(errors, [])
  assert.deepEqual(ids, entries.map(e => e.id))
  assert.deepEqual(failures, [])
}
