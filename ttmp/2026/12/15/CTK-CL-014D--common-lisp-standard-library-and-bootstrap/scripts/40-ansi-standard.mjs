import * as structures from './22-originals.mjs'
import * as iteration from './11-iteration.mjs'
import * as sequences from './31-cons.mjs'
import * as language from './40-language.mjs'
import { owner } from './40-language.mjs'
import { Session, memoryFiles } from '@go-go-golems/ctk-common-lisp'
import { memFS } from '@go-go-golems/ctk-run/wasi'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { registry, observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

const inputs = process.argv.slice(2)
const { previous, read } = registry(inputs)
const [recovery, numbers, arrays, symbols, io] = inputs.slice(4)
const old = new Map()
for (const file of [join(recovery, 'sources/ansi-vm-cl011.tsv'), join(recovery, 'sources/ansi-vm-cl013.tsv'),
                    join(numbers, 'sources/numbers-results.tsv'), join(arrays, 'sources/30-results.tsv'), join(symbols, 'sources/40-results.tsv'), join(io, 'sources/40-results.tsv')]) {
  const [header, ...rows] = readFileSync(file, 'utf8').trimEnd().split('\n')
  const columns = header.split('\t')
  const reference = columns.findIndex(name => ['expected', 'sbcl', 'packet'].includes(name))
  assert(reference > 0)
  for (const row of rows) {
    const fields = row.split('\t'), id = fields[0]
    if (JSON.parse(fields[fields.length - 1]) === null || fields[2] === 'upstream-only') continue
    const packet = JSON.parse(fields[reference])
    if (old.has(id)) assert.deepEqual(packet, old.get(id), id)
    old.set(id, packet)
  }
}
assert.equal(old.size, 8812)
const sizes = new Map(Object.entries({"iteration":841,"cons":1882,"strings":509,"structures":1394,"data-and-control-flow":1423,"eval-and-compile":326,"streams":803,"pathnames":214,"files":87,"reader":674,"printer":2398}))
const chapters = new Map([...previous].filter(([, row]) => sizes.has(row.chapter)))
for (const [name, count] of sizes) {
  const chapter = [...chapters].filter(([, row]) => row.chapter === name)
  assert.equal(chapter.length, count)
  console.log('CHAPTER', name, count, 'original', chapter.filter(([, r]) => r.origin === 'original').length,
    'previously matched', chapter.filter(([id]) => old.has(id)).length)
}
const ioSources = ['auxiliary/pathnames-aux.lsp', 'pathnames/make-pathname.lsp', 'auxiliary/printer-aux.lsp', 'printer/print-symbols.lsp', 'printer/pprint-dispatch.lsp', 'universe.lsp']
const timeout = 10 * 60_000 // matches the Gate job limit


// Recreate the complete source catalog before changing the reviewed set.
if (inputs.includes('--catalog')) {
  const { rows } = read(new Set(), { timeout })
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


const extraSources = [...new Set([...ioSources, ...iteration.extraSources, ...structures.extraSources, ...sequences.extraSources, ...language.extraSources])]
const manifest = readFileSync(new URL('./40-reviewed.tsv', import.meta.url), 'utf8')
assert.equal(createHash('sha256').update(manifest).digest('hex'), '284a752bdb912b193a719c1b5704aa5a03a5f813c440046cc0d6a650b79b0790')
const review = new Map(manifest.trimEnd().split('\n').slice(1).map(line => line.split('\t')))
assert.deepEqual(new Set(review.keys()), new Set(chapters.keys()))
const scope = inputs[9]
const approved = new Set([...review.keys()].filter(id => {
  const chapter = chapters.get(id).chapter, group = owner(chapter)
  return review.get(id) === 'execute' &&
    (scope === 'ansi-standard' || scope === 'ansi-iteration' && group === iteration ||
     scope === 'ansi-cons' && group === sequences || scope === 'ansi-more' && chapter === 'structures' ||
     scope === 'ansi-control' && ['data-and-control-flow', 'eval-and-compile'].includes(chapter) ||
     scope === 'ansi-io-loop' && ['streams', 'pathnames', 'files', 'printer', 'reader'].includes(chapter) && !old.has(id))
}))
assert(approved.size)
const prior = [...approved].filter(id => old.has(id))
const driver = join(process.cwd(), io, 'scripts/40-reference.lisp')
const { rows, aux, sources, fileset } = read(approved, { driver, mode: 'review', sandbox: true, extraSources, timeout })
const entries = [], seen = new Set(), unavailable = new Set()
// Exceptions are the union of independently reviewed first runs. Only
// the groups below may disagree with the archive. Keep them out of the
// archive + SBCL + VM intersection, even if both implementations agree.
const exceptions = new Set([
  'DEFINE-COMPILER-MACRO.8', 'DESTRUCTURING-BIND.ERROR.10', 'EQUAL.13', 'EQUAL.14',
  'FORMAT.A.29', 'FORMAT.E.20', 'FORMAT.E.6', 'FORMAT.F.5',
  'FORMAT.F.8', 'FORMAT.S.29', 'LOOP.1.39', 'LOOP.1.40',
  'LOOP.1.41', 'LOOP.1.42', 'LOOP.1.43', 'MACROLET.36',
  'MAKE-STRING-INPUT-STREAM.10', 'MAKE-STRING-OUTPUT-STREAM.12', 'NSTRING-CAPITALIZE.12', 'NSTRING-DOWNCASE.11',
  'NSTRING-UPCASE.11', 'PPRINT-LOGICAL-BLOCK.7', 'PRINT-LEVEL.8', 'PRINT-LEVEL.9',
  'PRINT-STRUCTURE.1', 'PRINT.STRING.NIL.1', 'PRINT.STRING.NIL.2', 'PROCLAIM.ERROR.7',
  'SHIFTF.7', 'SIMPLE-STRING-P.8', 'SIMPLE-STRING-P.9', 'SIMPLE-STRING.11',
  'SIMPLE-STRING.12', 'SIMPLE-STRING.13', 'STRING-CAPITALIZE.11', 'STRING-DOWNCASE.11',
  'STRING-EQUAL.NIL-ARRAY.1', 'STRING-GREATERP.NIL-ARRAY.1', 'STRING-LEFT-TRIM.20', 'STRING-LESSP.NIL-ARRAY.1',
  'STRING-NOT-EQUAL.NIL-ARRAY.1', 'STRING-NOT-GREATERP.NIL-ARRAY.1', 'STRING-NOT-LESSP.NIL-ARRAY.1', 'STRING-RIGHT-TRIM.20',
  'STRING-TRIM.20', 'STRING-UPCASE.11', 'STRING.10', 'STRING.12',
  'STRING.13', 'STRING.8', 'STRING.9', 'STRING/=.NIL-ARRAY.1',
  'STRING<.NIL-ARRAY.1', 'STRING<=.NIL-ARRAY.1', 'STRING=.NIL-ARRAY.1', 'STRING>.NIL-ARRAY.1',
  'STRING>=.NIL-ARRAY.1', 'STRINGP.10', 'STRINGP.9', 'WITH-INPUT-FROM-STRING.10',
  'WRITE-LINE.2', 'WRITE-STRING.2',
])
const divergences = new Set(['LOOP.1.40', 'LOOP.1.41', 'LOOP.1.42', 'LOOP.1.43',
  'FORMAT.F.5', 'FORMAT.F.8', 'FORMAT.E.6'])
const sbcl = new Map()
for (const [id, file, raw, printed, tags, checked] of rows) {
  if (!approved.has(id)) {
    assert.equal(checked, '')
    continue
  }
  assert(!seen.has(id) && raw && file === chapters.get(id).file, id)
  seen.add(id)
  const body = Buffer.from(raw, 'latin1').toString('utf8')
  if (checked.startsWith('reference-error ')) {
    unavailable.add(id)
    const [target, diagnostic, result] = checked.split('\t')
    const [_, ...expected] = target.split(' ')
    if (result?.startsWith('observed')) sbcl.set(id, result.split(' ').slice(1))
    if (id === 'PRINT-STRUCTURE.1') assert(diagnostic.includes('PRINT-STRUCT-1'))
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


// Keep the SBCL branch of conditionally defined definitions. Only the listed
// calls enter the fixture set. No unreviewed top-level form is evaluated.
const definitions = new Map()
for (const source of [aux, ...[...sources].filter(([k]) => k !== 'universe.lsp').map(([, v]) => v)]) {
  for (const def of source.split(/\n\n|\n(?=\(def)/)) {
    const name = def.trimStart().match(/^\(def(?:un|macro|type|var|constant|parameter) ([^\s]+)\s/)?.[1]
    if (name && !definitions.has(name)) definitions.set(name, def)
  }
}
assert(definitions.get('delete-all-versions').includes('(directory wild-pathname)'))
definitions.set('evaluation', '(defparameter regression-test::*compile-tests* nil)')
// The current LOOP compiler can execute the actual upstream helper.
const paths = sources.get('universe.lsp').split('(defparameter *pathnames*')[1].split('\n\n')[0]
assert.equal(paths.match(/\(make-pathname /g).length, 16)
definitions.set('*pathnames*', '(defparameter *pathnames*' + paths)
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
function fixtures(s, entry) {
  const { printed, id } = entry, { chapter } = chapters.get(id)
  const helpers = new Map(definitions)
  const names = new Set()
  function add(name) {
    if (names.has(name)) return
    for (const dep of deps[name] ?? []) add(dep)
    names.add(name)
  }
  const tokens = new Set(printed.toLowerCase().split(/[() #'\s]+/))
  for (const name of roots) if (tokens.has(name)) add(name)
  owner(chapter).setup({ s, ...entry, chapter, aux, sources, helpers, add })
  return { names: [...names], helpers }
}
function context(entry, fixture) {
  const { id } = entry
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
    const { names, helpers } = fixtures(s, entry)
    fixture.push(...names)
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
  const fixture = []
  let session, actual, outcome = 'setup', detail = '-'
  try {
    session = context(entry, fixture)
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
  if (unavailable.has(id)) {
    if (outcome === 'disagreement' && divergences.has(id) && sbcl.has(id)) {
      assert.deepEqual(actual, sbcl.get(id), id)
      outcome = 'archive-difference'
      detail = 'VM agrees with observed SBCL result'
    }
    if (id === 'PRINT-STRUCTURE.1' && outcome === 'execution' &&
        detail.includes('Assertion failed: (EQ (CAR CL-TEST::VALS) (QUOTE CL-TEST::PRINT-STRUCT-1))')) {
      outcome = 'archive-assertion'
      detail = 'Unescaped structure name read in a different package fails assertion on both implementations'
    }
  }
  const counts = groups[chapter] ??= {}
  counts[outcome] = (counts[outcome] ?? 0) + 1
  if (outcome === 'match') { if (!unavailable.has(id)) qualified.add(id) }
  else if (!outcome.startsWith('archive-')) failures.push(id)
  console.log(['RESULT', id, chapter, unavailable.has(id) ? 'upstream-only' : old.has(id) ? 'prior' : 'new', fixture.join(',') || '-', outcome, detail,
    JSON.stringify(expected), JSON.stringify(actual ?? null)].join('\t'))
}
console.log('SUMMARY', JSON.stringify({ reviewed: approved.size, compared: entries.length - unavailable.size, upstreamOnly: unavailable.size, allMatched: Object.values(groups).reduce((n, g) => n + (g.match ?? 0), 0), failed: failures.length,
  groups, previous: old.size, distinct: qualified.size, additions: qualified.size - old.size }))
assert.deepEqual(failures, [])
assert.equal(entries.length, approved.size)
for (const id of unavailable) assert(exceptions.has(id), id)
