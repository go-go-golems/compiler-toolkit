import { Session, memoryFiles } from '@go-go-golems/ctk-common-lisp'
import { memFS } from '@go-go-golems/ctk-run/wasi'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { registry, observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

const inputs = process.argv.slice(2)
const { previous, read } = registry(inputs)
const [recovery, numbers, arrays, symbols] = inputs.slice(4)
const old = new Map()
for (const file of [join(recovery, 'sources/ansi-vm-cl011.tsv'), join(recovery, 'sources/ansi-vm-cl013.tsv'),
                    join(numbers, 'sources/numbers-results.tsv'), join(arrays, 'sources/30-results.tsv'), join(symbols, 'sources/40-results.tsv')]) {
  for (const row of readFileSync(file, 'utf8').trimEnd().split('\n').slice(1)) {
    const fields = row.split('\t'), id = fields[0], packet = JSON.parse(fields[fields.length - 1])
    if (packet === null || fields[2] === 'upstream-only') continue
    if (old.has(id)) assert.deepEqual(packet, old.get(id), id)
    old.set(id, packet)
  }
}
assert.equal(old.size, 7652)
const sizes = new Map([['streams', 803], ['pathnames', 214], ['files', 87], ['reader', 674], ['printer', 2398]])
const chapters = new Map([...previous].filter(([, row]) => sizes.has(row.chapter)))
for (const [name, count] of sizes) {
  const chapter = [...chapters].filter(([, row]) => row.chapter === name)
  assert.equal(chapter.length, count)
  console.log('CHAPTER', name, count, 'original', chapter.filter(([, r]) => r.origin === 'original').length,
    'previously matched', chapter.filter(([id]) => old.has(id)).length)
}
const extraSources = ['auxiliary/pathnames-aux.lsp', 'pathnames/make-pathname.lsp', 'auxiliary/printer-aux.lsp', 'printer/print-symbols.lsp', 'printer/pprint-dispatch.lsp', 'universe.lsp']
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
assert.equal(createHash('sha256').update(manifest).digest('hex'), 'fecf2f5a4f21d86e1654a25d8ab652646cab346f1d9743dadc7e0c908447bc9c')
const review = new Map(manifest.trimEnd().split('\n').slice(1).map(line => line.split('\t')))
assert.deepEqual(new Set(review.keys()), new Set(chapters.keys()))
const approved = new Set([...review.keys()].filter(id => review.get(id) === 'execute'))
const prior = [...chapters.keys()].filter(id => old.has(id))
assert.equal(prior.length, 16)
for (const id of prior) assert(approved.has(id), id)
const driver = fileURLToPath(new URL('./40-reference.lisp', import.meta.url))
const { rows, aux, sources, fileset } = read(approved, { driver, mode: 'review', sandbox: true, extraSources, timeout })
const entries = [], seen = new Set(), unavailable = new Set()
const exceptions = new Set(['WRITE-STRING.2', 'WRITE-LINE.2', 'MAKE-STRING-INPUT-STREAM.10',
  'MAKE-STRING-OUTPUT-STREAM.12', 'WITH-INPUT-FROM-STRING.10', 'PRINT.STRING.NIL.1',
  'PRINT.STRING.NIL.2', 'PPRINT-LOGICAL-BLOCK.7'])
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


// Keep the SBCL branch of conditionally defined helpers. Only the listed
// calls enter the fixture set. No unreviewed top-level form is evaluated.
const helpers = new Map()
for (const source of [aux, ...[...sources].filter(([k]) => k !== 'universe.lsp').map(([, v]) => v)]) {
  for (const def of source.split(/\n\n|\n(?=\(def)/)) {
    const name = def.trimStart().match(/^\(def(?:un|macro|type|var|parameter) ([^\s]+)\s/)?.[1]
    if (name && !helpers.has(name)) helpers.set(name, def)
  }
}
assert(helpers.get('delete-all-versions').includes('(directory wild-pathname)'))
helpers.set('evaluation', '(defparameter regression-test::*compile-tests* nil)')
// Retain exactly the pathname constructors in the fixture. MAPCAN over
// the quoted calls is equivalent to LOOP APPEND for this helper.
const paths = sources.get('universe.lsp').split('(defparameter *pathnames*')[1].split('\n\n')[0]
const constructors = paths.slice(paths.indexOf("'((make-pathname"), paths.indexOf('append (ignore-errors')).trim()
assert.equal(constructors.match(/\(make-pathname /g).length, 16)
helpers.set('*pathnames*', "(defparameter *pathnames* (mapcan (lambda (form) (ignore-errors (list (eval form)))) " + constructors + "))")
const deps = {
  'my-with-standard-io-syntax': ['*initial-print-pprint-dispatch*'],
  'pprint-dispatch-test-fn.1': [], 'pprint-dispatch-test-fn.2': [],
  'princ.symbol.fn': ['equalt'], 'prin1.symbol.fn': [],
  'not-mv': ['not-mv-fn'], 'notnot-mv': ['notnot-mv-fn'], 'signals-error': ['evaluation', 'printable-p'],
  'signals-type-error': ['evaluation', 'printable-p'], 'signals-error-always': ['signals-error'],
  'do-special-strings': ['make-special-string'], 'string=t': ['notnot-mv'], 'subtypep*': ['notnot'],
  'make-pathname-test': ['*null-pathname*'],
}
for (const name of ['eqt', 'eqlt', 'equalt', 'equalpt', '=t', '<=t']) deps[name] = ['notnot']
const roots = [...Object.keys(deps), 'expand-in-current-env', 'notnot', 'typep*', 'typef',
  '*pathnames*', 'delete-all-versions', 'my-with-standard-io-syntax', 'formatter-call-to-string', 'trim-list']
function fixtures({ printed }) {
  const names = new Set()
  function add(name) {
    if (names.has(name)) return
    for (const dep of deps[name] ?? []) add(dep)
    names.add(name)
  }
  const tokens = new Set(printed.toLowerCase().split(/[() #'\s]+/))
  for (const name of roots) if (tokens.has(name)) add(name)
  return [...names]
}
function context(id, fixture) {
  const s = new Session(), w = s.world
  try {
    w.current = w.makePackage('CL-TEST').use(w.package('CL'))
    w.intern(id)
    w.makePackage('REGRESSION-TEST').use(w.package('CL'))
    const candidate = chapters.get(id)
    if (['streams', 'pathnames', 'files'].includes(candidate.chapter)) {
      const fs = memFS(Object.fromEntries([...fileset].map(([file, bytes]) => [file, Uint8Array.from(bytes)])))
      const provider = memoryFiles(fs)
      s.files(provider)
      if (candidate.chapter === 'streams') provider.mkdir(['scratch']) // ENSURE-DIRECTORIES-EXIST.8
      s.evaluate(`
        (setq *default-pathname-defaults* #P"/")
        (setf (logical-pathname-translations "CLTEST") '(("**;*.*.*" "/**/*.*"))
              (logical-pathname-translations "CLTESTROOT") '(("**;*.*.*" "/**/*.*")))`)
    }
    for (const name of fixture) {
      assert(helpers.has(name), name)
      s.evaluate(helpers.get(name), name)
    }
    return s
  } catch (e) { s.close(); throw e }
}


// RT:EQUALP-WITH-CASE compares vectors by length and elements, recursively.
// Preserve the raw packet in the ledger. A zero-length vector with element
// type NIL and the empty string have the same contents, including in lists.
const contents = token => token.replace(/#N0(?=$|[,\)])/g, '#S')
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
    outcome = actual.length === expected.length && actual.every((x, i) => contents(x) === contents(expected[i])) ? 'match' : 'disagreement'
    if (outcome === 'match' && actual.some((x, i) => x !== expected[i])) detail = 'empty vector contents'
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
