import assert from 'node:assert/strict'
import * as places from './32-places.mjs'
import * as names from './23-names.mjs'
import * as io from './12-io.mjs'
import * as structures from './22-originals.mjs'
import * as iteration from './11-iteration.mjs'
import * as sequences from './31-cons.mjs'

export function owner(chapter) {
  if (chapter === 'iteration') return iteration
  if (chapter === 'cons' || chapter === 'strings') return sequences
  if (chapter === 'structures') return structures
  if (chapter === 'data-and-control-flow' || chapter === 'eval-and-compile') return { select, setup }
  return io
}

// Every selected body has an original, enabled source occurrence. Suite
// setup, wildcard file queries and reader syntax run only in the archive
// sandbox on SBCL and against the injected in-memory file tree on the VM.
export const extraSources = [...names.extraSources, ...places.extraSources, ...io.extraSources,
  'eval-and-compile/constantp.lsp', 'eval-and-compile/symbol-macrolet.lsp',
  ...['catch', 'defconstant', 'defparameter', 'defun', 'defvar', 'equalp', 'funcall'].map(key => 'data-and-control-flow/' + key + '.lsp')]
const universe = /UNIVERSE|CHECK-TYPE-ERROR|CHECK-TYPE-PREDICATE|CHECK-PREDICATE|CHECK-EQUIVALENCE/
function select(row) {
  const { id, printed } = row
  const review = names.select(row)
  if (review) return review
  if (id === 'EVAL-WHEN.1') return 'file-compiler'
  if (universe.test(printed)) return 'harness-universe'
  if (printed.includes('RANDOM') || printed.includes('(COIN ')) return 'random-workload'
  if (/\((?:FIND-CLASS|DEFCLASS|DEFGENERIC|DEFMETHOD|MAKE-INSTANCE) /.test(printed)) return 'CL-015-classes'
  return 'execute'
}
function setup(ctx) {
  names.setup(ctx)
  places.setup(ctx)
  const { id, printed, helpers, add, sources } = ctx
  function install(name, expression) {
    assert(expression && !/^\(deftest /m.test(expression), name)
    helpers.set(name, expression)
    add(name)
  }
  const universe = sources.get('universe.lsp').split('\n')
  if (id === 'EQUAL.1') install('*symbols*', universe.slice(233, 267).join('\n'))
  if (id === 'EQUAL.5') install('*characters*', universe.slice(158, 180).join('\n'))
  if (id === 'EQUALP.1') io.setup(ctx)
  if (id === 'EQUALP.16') {
    const source = sources.get('data-and-control-flow/equalp.lsp')
    const records = source.match(/^\(defstruct equalp-struct-16[^\n]*\n\s+a b c\)/gm)
    assert.equal(records.length, 2)
    install('equalp-struct-16', records.join('\n'))
  }
  if (id === 'CONSTANTP.6') {
    add('notnot-mv')
    add('constantp-test-symbol')
    add('constantp-macro')
  }
  if (id === 'SYMBOL-MACROLET.ERROR.2') add('constant-for-symbol-macrolet.error.2')
  if (id === 'DEFUN.4') {
    const source = sources.get('data-and-control-flow/defun.lsp')
    const writer = source.match(/\(report-and-ignore-errors\s+(\(defun \(setf defun-test-fun-4\)[^]*?)\)\n\n/)
    install('defun-test-fun-4-writer', writer[1])
  }
  if (printed.includes('(CHECK-VALUES ')) {
    add('check-values-length')
    add('check-values')
  }
  const tokens = new Set(printed.toLowerCase().split(/[() #'\s]+/))
  for (const key of ['catch.11-fn', 'test-constant-1', 'test-constant-2', '*defparameter-test-var-1*', '*defvar-test-var-1*',
                     'defun-test-fun-1', 'defun-test-fun-2', 'defun-test-fun-3', 'defun-test-fun-4', 'xcons',
                     'make-int-list', 'make-list-expr']) if (tokens.has(key)) add(key)
}
