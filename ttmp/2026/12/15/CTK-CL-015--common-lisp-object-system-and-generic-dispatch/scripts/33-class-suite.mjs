import assert from 'node:assert/strict'
import { fixtureFiles, fixtureSession, prepare } from './32-vm.mjs'
import { observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

const loader = 'objects/load.lsp'
const common = 'objects/defgeneric-method-combination-aux.lsp'
const generated = 'objects/defclass.lsp'
export const chapter = objects => [...new Set([...fixtureFiles, 'auxiliary/defclass-aux.lsp', loader, common, generated,
  ...[...objects.values()].filter(r => r.origin === 'original').map(r => r.file)])]

const message = error => error.message.replace(/\s+/g, ' ').trim()

function register(s, sources) {
  // The host supplies the reviewed sources of LOAD in the same order as
  // objects/load.lsp. Its COMPILE-AND-LOAD* dependency was loaded by prepare.
  const files = [...sources.get(loader).matchAll(/^\s*\(load "([^"]+)"\)/gm)].map(m => 'objects/' + m[1])
  assert.deepEqual(files.slice().sort(), [...sources.keys()].filter(f => f.startsWith('objects/') && f !== loader).sort())
  const errors = []
  let loads = 0, skipped = 0
  for (const file of files) {
    const text = sources.get(file)
    const reader = s.source(text, file)
    let start = 0, reports = ''
    s.output(text => { reports += text })
    try {
      // Both #.(gensym) calls in defclass-errors and the metaclass
      // expression of the conditional below were reviewed at this pin.
      if (file === 'objects/defclass-errors.lsp' || file === 'objects/defgeneric.lsp') s.readEval()
      for (let form; (form = reader.read());) {
        start = form.start
        const source = text.slice(start, form.end)
        if (source.startsWith('(compile-and-load ')) {
          // The nine short-combination files request an already loaded
          // helper file. The upstream loader caches the same source.
          assert.equal(source, '(compile-and-load "defgeneric-method-combination-aux.lsp")')
          assert(files.indexOf(file) > files.indexOf(common))
          loads++
          continue
        }
        if (file === 'objects/defgeneric.lsp' && source.startsWith('(when ')) {
          // The metaclass-dependent DEFGENERIC.30 is absent from the
          // authoritative registry. Its optional setup has no other clients.
          assert(source.includes('(deftest defgeneric.30\n'))
          skipped++
          continue
        }
        try { s.evaluate(form) }
        catch (error) {
          errors.push([file, text.slice(0, start).split('\n').length, message(error)])
        }
      }
    } catch (error) {
      console.log('REGISTRATION-FAILURE', file, start, message(error))
      throw error
    } finally { reader.close(); s.readEval(false); s.output() }
    if (reports) errors.push([file, 'REPORT-AND-IGNORE-ERRORS', reports.replace(/\s+/g, ' ').trim()])
  }
  assert.equal(loads, 9)
  assert.equal(skipped, 1)
  for (const error of errors) console.log('SETUP', ...error)
  const ids = observe(s, s.evaluate('(values-list (mapcar (function rt::name) (cdr rt::*entries*)))'))
  console.log('REGISTRATION', ids.length, 'SETUP-FAILURES', errors.length)
  return { ids, errors }
}

export function run(inputs, entries) {
  const s = fixtureSession()
  try {
    const load = prepare(s, inputs)
    load('auxiliary/defclass-aux.lsp')
    const { ids, errors } = register(s, inputs.sources)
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
    for (const { id, site, expected } of entries) {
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
        failures.push(id)
      }
      groups[outcome] = (groups[outcome] ?? 0) + 1
      console.log(['RESULT', id, 'objects', 'new', site, outcome, detail, JSON.stringify(expected), JSON.stringify(actual)].join('\t'))
    }
    console.log('SUMMARY', JSON.stringify({ registrations: ids.length, setupErrors: errors.length, total: entries.length, groups }))
    assert.deepEqual(errors, [])
    assert.deepEqual(ids, entries.map(e => e.id))
    assert.deepEqual(failures, [])
  } finally { s.close() }
}
