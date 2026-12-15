import assert from 'node:assert/strict'
import { Session, memoryFiles } from '@go-go-golems/ctk-common-lisp'
import { memFS } from '@go-go-golems/ctk-run/wasi'
import { observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

export const fixtureFiles = [
  'rt-package.lsp', 'rt.lsp', 'cl-test-package.lsp', 'auxiliary/ansi-aux-macros.lsp',
  'cl-symbol-names.lsp', 'universe.lsp',
]

export function fixtureSession() {
  return new Session().files(memoryFiles(memFS({})))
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
  load('auxiliary/ansi-aux.lsp', [12, 22], [74, 95], [200, 205], [287, 338], [395, 402], [409, 412],
    [805, 809], [826, 857], [1188, 1189])
  load('cl-symbol-names.lsp', [1912, 1939], [2066, 2143])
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
