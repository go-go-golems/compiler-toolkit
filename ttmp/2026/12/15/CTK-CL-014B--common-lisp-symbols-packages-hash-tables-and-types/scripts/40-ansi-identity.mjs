import { Session } from '@go-go-golems/ctk-common-lisp'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { registry, observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

const inputs = process.argv.slice(2)
const { previous, read } = registry(inputs)
const [recovery, numbers, arrays] = inputs.slice(4)
const old = new Map()
for (const file of [join(recovery, 'sources/ansi-vm-cl011.tsv'), join(recovery, 'sources/ansi-vm-cl013.tsv'),
                    join(numbers, 'sources/numbers-results.tsv'), join(arrays, 'sources/30-results.tsv')]) {
  for (const row of readFileSync(file, 'utf8').trimEnd().split('\n').slice(1)) {
    const fields = row.split('\t'), id = fields[0], packet = JSON.parse(fields[fields.length - 1])
    if (packet === null) continue
    if (old.has(id)) assert.deepEqual(packet, old.get(id), id)
    old.set(id, packet)
  }
}
assert.equal(old.size, 5756)
const sizes = new Map([['symbols', 1145], ['packages', 500], ['hash-tables', 158], ['types-and-classes', 626]])
const chapters = new Map([...previous].filter(([, row]) => sizes.has(row.chapter)))
for (const [name, count] of sizes) {
  const chapter = [...chapters].filter(([, row]) => row.chapter === name)
  assert.equal(chapter.length, count)
  console.log('CHAPTER', name, count, 'original', chapter.filter(([, r]) => r.origin === 'original').length,
    'previously matched', chapter.filter(([id]) => old.has(id)).length)
}
const extraSources = ['auxiliary/cl-symbols-aux.lsp', 'auxiliary/package-aux.lsp', 'auxiliary/packages00-aux.lsp',
  'auxiliary/hash-table-aux.lsp', 'auxiliary/types-aux.lsp', 'types-and-classes/deftype.lsp',
  'eval-and-compile/constantp.lsp', 'data-and-control-flow/defconstant.lsp', 'symbols/special-operator-p.lsp',
  'packages/do-symbols.lsp', 'packages/do-external-symbols.lsp', 'packages/import.lsp', 'types-and-classes/typep.lsp',
  'types-and-classes/subtypep-complex.lsp']
const timeout = 10 * 60_000 // matches the Gate job limit

// Recreate the complete source catalog before changing the reviewed set.
if (inputs.includes('--catalog')) {
  const { rows } = read(new Set(), { extraSources, timeout })
  for (const [id, file, raw, printed, tags, checked] of rows) {
    assert.equal(checked, '')
    if (!chapters.has(id)) continue
    const { chapter, origin, mentions } = chapters.get(id)
    assert.equal(origin === 'original', !!raw)
    console.log(['CATALOG', id, chapter, origin, file, mentions, tags,
      JSON.stringify(printed), JSON.stringify(Buffer.from(raw, 'latin1').toString('utf8')), old.has(id) ? 'prior' : 'new'].join('\t'))
  }
  console.log('INVENTORY', chapters.size)
  process.exit(0)
}

const manifest = readFileSync(new URL('./40-reviewed.tsv', import.meta.url), 'utf8')
assert.equal(createHash('sha256').update(manifest).digest('hex'), '14259fe160dde51e4fad40790d966cd843d223021ce5fed7073fc5069858bb50')
const review = new Map(manifest.trimEnd().split('\n').slice(1).map(line => line.split('\t')))
assert.deepEqual(new Set(review.keys()), new Set(chapters.keys()))
const approved = new Set([...review.keys()].filter(id => review.get(id) === 'execute'))
const prior = [...chapters.keys()].filter(id => old.has(id))
assert.equal(prior.length, 51)
for (const id of prior) assert(approved.has(id), id)
const driver = fileURLToPath(new URL('./40-reference.lisp', import.meta.url))
const { rows, aux, sources } = read(approved, { driver, mode: 'review', extraSources, timeout })
const entries = [], seen = new Set(), unavailable = new Set()
const exceptions = new Set(['MAKE-SYMBOL.11', 'SXHASH.8', 'INTERN.3', 'SUBTYPEP.EQL.1', 'SUBTYPEP.EQL.2',
  'SUBTYPEP.MEMBER.17', 'SUBTYPEP.MEMBER.18'])
for (const [id, file, raw, printed, tags, checked] of rows) {
  if (!approved.has(id)) {
    assert.equal(checked, '')
    if (chapters.has(id)) {
      const row = chapters.get(id)
      console.log(['OUTSIDE', id, row.chapter, row.origin, row.file, row.mentions, review.get(id)].join('\t'))
    }
    continue
  }
  assert(!seen.has(id) && raw && file === chapters.get(id).file, id)
  seen.add(id)
  const body = Buffer.from(raw, 'latin1').toString('utf8')
  if (checked.startsWith('reference-error ')) {
    unavailable.add(id)
    const [_, ...expected] = checked.split('\t')[0].split(' ')
    entries.push({ id, file, body, printed, expected })
    console.log(['UNAVAILABLE', id, checked.replace(/\s+/g, ' ')].join('\t'))
    continue
  }
  const [verified, ...expected] = checked.split(' ')
  assert.equal(verified, 'checked', id)
  if (old.has(id)) assert.deepEqual(expected, old.get(id), id)
  entries.push({ id, file, body, printed, expected })
  console.log(['SBCL', id, old.has(id) ? 'prior' : 'new', JSON.stringify(expected)].join('\t'))
}
assert.deepEqual(seen, approved)
console.log('REFERENCE', entries.length - unavailable.size, 'prior', prior.length)

const helpers = new Map()
for (const source of [aux, ...sources.values()]) {
  for (const def of source.split(/\n\n|\n(?=\(def)/)) {
    const name = def.trimStart().match(/^\(def(?:un|macro|type) ([^ ]+) /)?.[1]
    if (name) helpers.set(name, def)
  }
}

// The same unescaped printer specialization as the CL-014A ledger.
helpers.set('printable-p-specialized', `
  (defparameter regression-test::*compile-tests* nil)
  (defun printable-p (obj)
    (handler-case (and (stringp (princ-to-string obj)) t)
      (condition () nil)))`)

// Only the LOOP construct in this auxiliary helper is lowered to TAGBODY.
// Preserve the archive predicate, the tested symbols, the full property
// walk and the order of collected indicators. Exercise both outcomes below.
const original = helpers.get('test-if-not-in-cl-package')
const start = original.indexOf('(loop for e = plist')
const when = original.indexOf('when (and', start)
const collect = original.indexOf('collect indicator', when)
assert(start > 0 && when > start && collect > when)
helpers.set('test-if-not-in-cl-package', original.slice(0, start) + `
  (let ((e plist) indicator result)
    (tagbody
     again
      (setq indicator (car e))
      (unless e (go done))
      (when ${original.slice(when + 'when '.length, collect)}
        (push indicator result))
      (setq e (cddr e))
      (go again)
     done)
    (nreverse result))` + original.slice(collect + 'collect indicator)'.length))

helpers.set('import-test-name', '(defvar *import-package-test-name* "ITP-1")')
const setups = sources.get('auxiliary/packages00-aux.lsp').split(/\n\n+/)
  .map(x => x.trim()).filter(x => x.startsWith('(report-and-ignore-errors'))
  .map(x => x.slice('(report-and-ignore-errors'.length, -1).trim())
assert.equal(setups.length, 8)
helpers.set('package-fixtures', setups.join('\n'))
const deps = {
  'not-mv': ['not-mv-fn'], 'notnot-mv': ['notnot-mv-fn'], 'signals-error': ['printable-p-specialized'],
  'signals-type-error': ['printable-p-specialized'], 'signals-error-always': ['signals-error'],
  'handle-non-abort-restart': ['has-non-abort-restart'], 'multiple-value-bind*': ['check-values-length'],
  'check-values': ['check-values-length'], 'string=t': ['notnot-mv'], 'subtypep*': ['notnot'],
  'subtypep-and-contrapositive-are-consistent': ['subtypep*', 'eqlt'],
  'is-external-symbol-of': ['eqt'], 'test-if-not-in-cl-package': ['is-external-symbol-of'],
  'set-up-packages': ['safely-delete-package'],
  'collect-symbols': ['sort-symbols'], 'collect-external-symbols': ['sort-symbols'],
  'even-array': ['even-size-p'], 'check-not-complex-type': ['subtypep*'], 'check-complex-upgrading': ['subtypep*'],
}
for (const name of ['eqt', 'eqlt', 'equalt', 'equalpt', '=t', '<=t'])
  deps[name] = ['notnot']
for (const name of ['check-equivalence', 'check-disjointness', 'check-all-subtypep', 'check-all-not-subtypep'])
  deps[name] = ['check-subtypep']
const roots = [...Object.keys(deps), 'expand-in-current-env', 'notnot', 'check-subtypep', 'typep*',
  'safely-delete-package', 'string-designator-p', 'num-external-symbols-in-package',
  'external-symbols-in-package', 'num-symbols-in-package', 'sort-symbols', 'sort-package-list', 'trim-list']
function fixtures({ printed, file }) {
  const names = new Set()
  function add(name) {
    if (names.has(name)) return
    for (const dep of deps[name] ?? []) add(dep)
    names.add(name)
  }
  if (file.startsWith('packages/')) add('package-fixtures')
  if (printed.includes('*IMPORT-PACKAGE-TEST-NAME*')) add('import-test-name')
  const tokens = new Set(printed.toLowerCase().split(/[() ]+/))
  for (const name of roots) if (tokens.has(name)) add(name)
  return [...names]
}
function context(id, fixture) {
  const s = new Session(), w = s.world
  try {
    w.current = w.makePackage('CL-TEST').use(w.package('CL'))
    w.intern(id)
    w.keyword('TEST')
    w.makePackage('REGRESSION-TEST').use(w.package('CL'))
    for (const name of fixture) {
      assert(helpers.has(name), name)
      s.evaluate(helpers.get(name), name)
    }
    return s
  } catch (e) { s.close(); throw e }
}

const groups = {}, failures = [], qualified = new Set(old.keys())
for (const entry of entries) {
  const { id, body, file, expected } = entry
  const chapter = chapters.get(id).chapter
  const fixture = fixtures(entry)
  let session, actual, outcome = 'setup', detail = '-'
  try {
    session = context(id, fixture)
    outcome = 'execution'
    const values = session.evaluate(body, file + '#' + id)
    outcome = 'observation'
    actual = observe(session, values)
    outcome = actual.length === expected.length && actual.every((x, i) => x === expected[i]) ? 'match' : 'disagreement'
  } catch (error) {
    detail = error.message.replace(/\s+/g, ' ')
    if (outcome === 'execution' && /unbound (?:variable|function)/.test(detail)) outcome = 'missing-binding'
  } finally { session?.close() }
  const counts = groups[chapter] ??= {}
  counts[outcome] = (counts[outcome] ?? 0) + 1
  if (outcome === 'match') { if (!unavailable.has(id)) qualified.add(id) }
  else failures.push(id)
  console.log(['RESULT', id, chapter, unavailable.has(id) ? 'upstream-only' : old.has(id) ? 'prior' : 'new', fixture.join(',') || '-', outcome, detail,
    JSON.stringify(expected), JSON.stringify(actual ?? null)].join('\t'))
}
console.log('SUMMARY', JSON.stringify({ reviewed: approved.size, compared: entries.length - unavailable.size, upstreamOnly: unavailable.size, allMatched: entries.length - failures.length,
  groups, previous: old.size, distinct: qualified.size, additions: qualified.size - old.size }))
assert.deepEqual(failures, [])
assert.equal(entries.length, approved.size)
for (const id of unavailable) assert(exceptions.has(id), id)

const fixture = fixtures({ printed: '(TEST-IF-NOT-IN-CL-PACKAGE "abs")', file: 'symbols/negative-controls' })
const control = context('PROPERTY-CONTROLS', fixture)
try {
  const check = text => observe(control, control.evaluate('(test-if-not-in-cl-package "' + text + '")'))
  const w = control.world, cell = w.symbol(w.cl('ABS')).plist
  assert.deepEqual(check('abs'), ['NIL'])
  assert.deepEqual(check('ctk-no-such-external-symbol'), ['T'])
  cell.set(control.evaluate("'(#:private 1)")[0])
  assert.deepEqual(check('abs'), ['NIL'])
  cell.set(control.evaluate("'(car 1 #:private 2 :sentinel 3)")[0])
  assert.deepEqual(check('abs'), ['(CAR,(:SENTINEL,NIL))'])
  console.log('CONTROL missing export, hidden indicator and two visible indicators in order')
} finally { control.close() }
