import { Session } from '@go-go-golems/ctk-common-lisp'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { registry, observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'

const inputs = process.argv.slice(2)
const { previous, read } = registry(inputs)
const [recovery, numbers] = inputs.slice(4)
const old = new Map()
for (const file of [join(recovery, 'sources/ansi-vm-cl011.tsv'), join(recovery, 'sources/ansi-vm-cl013.tsv'),
                    join(numbers, 'sources/numbers-results.tsv')]) {
  for (const row of readFileSync(file, 'utf8').trimEnd().split('\n').slice(1)) {
    const fields = row.split('\t'), id = fields[0], packet = JSON.parse(fields[fields.length - 1])
    if (old.has(id)) assert.deepEqual(packet, old.get(id), id)
    old.set(id, packet)
  }
}
assert.equal(old.size, 2175)
const chapters = new Map([...previous].filter(([, row]) => ['arrays', 'sequences'].includes(row.chapter)))
for (const [name, count] of [['arrays', 1356], ['sequences', 3287]]) {
  const chapter = [...chapters].filter(([, row]) => row.chapter === name)
  assert.equal(chapter.length, count)
  console.log('CHAPTER', name, count, 'previously matched', chapter.filter(([id]) => old.has(id)).length)
}
const driver = fileURLToPath(new URL('./30-reference.lisp', import.meta.url))
const timeout = 10 * 60_000 // same as the Gate suite

// The source audit is a closed list. Adding ordinary compiler capabilities
// does not approve any previously excluded test for execution.
const manifest = readFileSync(new URL('./30-reviewed.tsv', import.meta.url), 'utf8')
assert.equal(createHash('sha256').update(manifest).digest('hex'), 'ccaec09e858af173dbd13961f13bc141213c60850e188e463f23fb3c9ecad994')
const review = new Map(manifest.trimEnd().split('\n').slice(1).map(line => line.split('\t')))
assert.deepEqual(new Set(review.keys()), new Set(chapters.keys()))
const approved = new Set([...review.keys()].filter(id => review.get(id) === 'execute'))
assert.equal(approved.size, 3682)
const previousNames = [...chapters.keys()].filter(id => old.has(id))
assert.equal(previousNames.length, 98)
for (const id of previousNames) assert(approved.has(id), id)

const { rows, aux, sources } = read(approved, {
  driver, mode: 'arrays', timeout, extraSources: ['arrays/vector-push.lsp', 'arrays/vector-push-extend.lsp'],
})
const entries = [], seen = new Set()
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
  const [verified, ...expected] = checked.split(' ')
  assert.equal(verified, 'checked', id)
  if (old.has(id)) assert.deepEqual(expected, old.get(id), id)
  const body = Buffer.from(raw, 'latin1').toString('utf8')
  entries.push({ id, file, body, printed, expected })
  console.log(['SBCL', id, old.has(id) ? 'prior' : 'new', JSON.stringify(expected)].join('\t'))
}
assert.deepEqual(seen, approved)
console.log('REFERENCE', entries.length, 'prior', previousNames.length)

const helpers = new Map()
for (const source of [aux, ...sources.values()]) {
  for (const def of source.split(/\n\n|\n(?=\(def)/)) {
    const name = def.trimStart().match(/^\(def(?:un|macro) ([^ ]+) /)?.[1]
    if (name) helpers.set(name, def)
  }
}

// The archive's PRINTABLE-P uses standard I/O syntax and WRITE-TO-STRING.
// For these conditions use the existing unescaped condition printer.
helpers.set('printable-p-specialized', `
  (defparameter regression-test::*compile-tests* nil)
  (defun printable-p (obj)
    (handler-case (and (stringp (princ-to-string obj)) t)
      (condition () nil)))`)

// Keep every runtime loop and original test expression. Only replace
// the constant type list after the SBCL driver has proven it identical.
const fixture = readFileSync(new URL('./30-types.lisp', import.meta.url), 'utf8').trim()
const macro = helpers.get('do-special-integer-vectors')
const staged = macro.replace(/,\(append \(loop for i from 1 to 32[^]*?'\(integer\)\)/, fixture)
assert.notEqual(staged, macro)
helpers.set('do-special-integer-vectors', staged)

const dependencies = {
  'do-special-integer-vectors': ['make-special-integer-vector'],
  'signals-error': ['printable-p-specialized'], 'signals-type-error': ['printable-p-specialized'],
  'signals-error-always': ['signals-error'],
  'check-values': ['check-values-length'], 'multiple-value-bind*': ['check-values-length'],
  'notnot-mv': ['notnot-mv-fn'], 'is-eql-p': ['eqlt'], 'is-not-eql-p': ['eqlt'],
  'array-unsigned-byte-fill-test-fn': ['eqt'], 'array-string-fill-test-fn': ['eqt'],
  'do-special-strings': ['make-special-string'],
}
for (const name of ['eqt', 'eqlt', 'equalt', 'equalpt', 'evendigitp', 'odddigitp',
                    'vector-push-error-test', 'vector-push-extend-error-test'])
  dependencies[name] = ['notnot']

// A quoted callback is just as significant as an operator. S1 and S2 in a
// LET binding are variables, despite their presence in the helper inventory.
const roots = [...Object.keys(dependencies), 'expand-in-current-env', 'make-adj-array', 'notnot', 'nextdigit', 'onep']
function fixtures(printed) {
  const symbols = new Set(printed.toLowerCase().split(/[() ]+/))
  const names = new Set()
  function add(name) {
    if (names.has(name)) return
    for (const dep of dependencies[name] ?? []) add(dep)
    names.add(name)
  }
  for (const name of roots) if (symbols.has(name)) add(name)
  return [...names]
}

// The initial replay found three original #P literals. Continue attempting
// their unmodified text and report the exact reader limitation separately.
const pathnames = new Set(['COUNT.ALLOW-OTHER-KEYS.2', 'COUNT-IF.ALLOW-OTHER-KEYS.2', 'COUNT-IF-NOT.KEYWORDS.2'])
const failures = [], deferred = [], groups = {}, qualified = new Set(old.keys())
for (const { id, body, file, printed, expected } of entries) {
  const fixture = fixtures(printed)
  const session = new Session()
  let actual, outcome = 'setup', detail = '-'
  try {
    if (fixture.includes('printable-p-specialized')) session.world.makePackage('REGRESSION-TEST')
    for (const name of fixture) {
      assert(helpers.get(name), name)
      session.evaluate(helpers.get(name), name)
    }
    outcome = 'execution'
    const values = session.evaluate(body, file + '#' + id)
    outcome = 'observation'
    actual = observe(session, values)
    outcome = actual.length === expected.length && actual.every((x, i) => x === expected[i]) ? 'match' : 'disagreement'
  } catch (error) {
    detail = error.message.replace(/\s+/g, ' ')
    if (outcome === 'execution' && /unbound (?:variable|function)/.test(detail)) outcome = 'missing-binding'
  } finally { session.close() }
  if (pathnames.has(id) && outcome === 'execution' && detail.endsWith('unknown dispatch #p'))
    outcome = 'pathname-reader'
  const chapter = chapters.get(id).chapter
  const counts = groups[chapter] ??= {}
  counts[outcome] = (counts[outcome] ?? 0) + 1
  if (outcome === 'pathname-reader') deferred.push(id)
  else if (outcome !== 'match') failures.push(id)
  else qualified.add(id)
  console.log(['RESULT', id, chapter, old.has(id) ? 'prior' : 'new', fixture.join(',') || '-', outcome, detail,
    JSON.stringify(expected), JSON.stringify(actual ?? null)].join('\t'))
}
console.log('SUMMARY', JSON.stringify({ reviewed: entries.length, matched: entries.length - failures.length - deferred.length, groups, deferred,
  previous: old.size, distinct: qualified.size, additions: qualified.size - old.size }))

// Independent VM witnesses. The original 26 push helpers catch any ERROR,
// so check the actual type and offending vector at the call site as well.
function controls() {
  const session = new Session()
  const check = (source, expected) =>
    assert.deepEqual(observe(session, session.evaluate(source, 'control')), expected, source)
  try {
    check(`(values (make-array nil :initial-element 42)
                   (make-array '(2 2) :initial-contents '((1 2) (3 4)))
                   (make-array '(2 0 0)) #*0101
                   (make-array 4 :fill-pointer 2 :initial-contents '(1 2 3 4))
                   (make-array 4 :fill-pointer 2 :element-type 'character :initial-contents "abcd"))`,
      ['#A[](42)', '#A[2,2](1,2,3,4)', '#A[2,0,0]()', '#*0101', '#(1,2)', '#S97.98'])
    // This original body has no returning reference packet on the review host.
    const source = rows.find(row => row[0] === 'COPY-SEQ.19')[2]
    assert.equal(source.trim(), "(copy-seq (make-array '(0) :element-type nil))")
    check(source, ['#N0'])
    session.evaluate(`
      (defun check-push (sequence value extend)
        (let ((v (copy-seq sequence)))
          (handler-case
            (if extend (vector-push-extend value v 1) (vector-push value v))
            (type-error (c)
              (values (eq v (type-error-datum c))
                      (not (typep v (type-error-expected-type c)))
                      (not (array-has-fill-pointer-p v)))))))
      (defun push-test (s v) (check-push s v nil))
      (defun extend-test (s v) (check-push s v t))`, 'controls')
    const push = entries.filter(x => /VECTOR-PUSH(-EXTEND)?-ERROR-TEST/.test(x.printed))
    assert.equal(push.length, 26)
    for (const { body } of push) {
      check(body.replace('vector-push-extend-error-test', 'extend-test').replace('vector-push-error-test', 'push-test'),
        ['T', 'T', 'T'])
    }
    console.log('CONTROLS 6 array wire tokens, 1 VM-only NIL-vector copy, 26 push type and datum checks')
  } finally { session.close() }
}
controls()
assert.deepEqual(failures, [])
