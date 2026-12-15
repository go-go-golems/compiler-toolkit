import assert from 'node:assert/strict'
import { fixtureFiles, fixtureSession, prepare, compare, message } from './32-vm.mjs'

const loader = 'objects/load.lsp'
const common = 'objects/defgeneric-method-combination-aux.lsp'
const generated = 'objects/defclass.lsp'
export const chapter = objects => [...new Set([...fixtureFiles, 'auxiliary/defclass-aux.lsp', loader, common, generated,
  ...[...objects.values()].filter(r => r.origin === 'original').map(r => r.file)])]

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
  return errors
}

export function run(inputs, entries) {
  const s = fixtureSession()
  try {
    const load = prepare(s, inputs)
    load('auxiliary/defclass-aux.lsp')
    const errors = register(s, inputs.sources)
    compare(s, 'objects', entries, errors)
  } finally { s.close() }
}
