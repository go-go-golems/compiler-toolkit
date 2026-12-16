// The complete environment chapter in upstream registry order.
// Test identities, chapter order and the generated body proofs come from
// the pinned registry. The CTK runtime executes original sources via RT.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { registry, observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'
import { fixtureFiles, fixtureSession, prepare, compare } from '../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/32-vm.mjs'

const args = process.argv.slice(2)
const { previous, read } = registry(args)
const sources = [
  'apropos', 'apropos-list', 'describe', 'disassemble', 'environment-functions', 'room',
  'time', 'trace', 'user-homedir-pathname',
  'decode-universal-time', 'encode-universal-time', 'get-universal-time',
  'sleep', 'get-internal-time', 'documentation', 'inspect', 'dribble', 'ed',
].map(name => 'environment/' + name + '.lsp')
const names = [...previous].filter(([, r]) => r.chapter === 'environment')
const approved = new Set(names.filter(([, r]) => sources.includes(r.file)).map(([id]) => id))
const generated = new Set(names.filter(([, r]) => r.origin === 'generated-or-unlocated').map(([id]) => id))
assert.equal(approved.size, 191)
assert.equal(generated.size, 18)
const inputs = read(approved, {
  driver: resolve(args[4]), mode: 'review', sandbox: true, timeout: 10 * 60_000,
  extraSources: [...fixtureFiles, 'auxiliary/random-aux.lsp', ...sources],
})
const entries = [], archiveOnly = []
for (const [id, file, raw, , , checked, producer, observed] of inputs.rows) {
  if (generated.has(id)) {
    assert.match(producer, /^environment\/environment-functions\.lsp@\d+$/)
    assert(!checked && !raw && observed, id)
  } else if (approved.has(id)) {
    assert(raw && file === previous.get(id).file && !producer, id)
  } else {
    assert(!checked && !observed, id)
    continue
  }
  const packet = observed ?? checked
  let history = producer ? 'generated' : 'original'
  const extraArg = 'reference-error T\tSIMPLE-ERROR SBCL mismatch ' + id + '\tobserved NIL'
  if (id === 'APROPOS.ERROR.2' && packet === extraArg ||
      id === 'APROPOS-LIST.ERROR.2' && packet.startsWith(extraArg + ' (')) {
    // SBCL accepts an optional third argument here. Keep the original
    // arity requirement and record the reference disagreement explicitly.
    history = 'archive-only'
    archiveOnly.push(id)
    console.log('REFERENCE-DRIFT', id, extraArg + (packet.length > extraArg.length ? ' (list)' : ''))
  } else assert(packet.startsWith('checked'), id + ': ' + packet)
  const [, ...expected] = packet.split('\t')[0].split(' ')
  entries.push({ id, site: producer ?? file, expected, history })
}
assert.deepEqual(entries.map(e => e.id), names.map(([id]) => id))
console.log('REFERENCE', entries.length - archiveOnly.length, 'ARCHIVE-ONLY', archiveOnly.length, 'ORIGINAL', approved.size, 'GENERATED', generated.size)

const s = fixtureSession()
try {
  const load = prepare(s, inputs)
  const readValues = source => observe(s, s.evaluate(source))
  const [symbols, ...absent] = readValues(`
    (values-list (cons (length *cl-symbols*)
      (loop for name in *cl-symbol-names*
            unless (eq :external (nth-value 1 (find-symbol name :common-lisp)))
            collect name)))`)
  console.log('STANDARD', symbols, 'NOT-EXTERNAL', absent.length, ...absent)
  assert.deepEqual(absent, [])
  for (const group of ['function', 'accessor', 'standard-generic-function']) {
    const list = '*cl-' + group + '-symbols*'
    const [total, ...missing] = readValues(`
      (values-list (cons (length ${list}) (remove-if #'fboundp ${list})))`)
    console.log('BINDINGS', group, total, 'UNBOUND', missing.length, ...missing)
    assert.deepEqual(missing, [])
  }
  const additions = readValues(`(values (not (null (fboundp 'ed)))
    (every (function macro-function) '(time trace untrace)))`)
  assert.deepEqual(additions, ['T', 'T'])
  console.log('ED, TIME, TRACE and UNTRACE present outside the function census')
  load('auxiliary/ansi-aux.lsp', [345, 393], [471, 474], [754, 760], [1029, 1068])
  load('auxiliary/random-aux.lsp', [13, 17])
  for (const file of sources) {
    // The final DISASSEMBLE.ERROR.3 has an upstream #-sbcl exclusion.
    // Only the original thirteen registered identities have a paired oracle.
    if (file === 'environment/disassemble.lsp') load(file, [1, 94])
    else load(file)
  }
  // Begin both modes with the reproducible SplitMix64 sequence from the
  // random-state tests. The upstream loops still draw every original sample.
  s.evaluate('(setq *random-state* #S(random-state :counter 0))')
  compare(s, 'environment', entries, [])
} finally { s.close() }
