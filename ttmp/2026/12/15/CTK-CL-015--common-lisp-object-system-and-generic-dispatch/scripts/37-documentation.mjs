// Documentation tests install temporary, package-local definitions and
// set and inspect documentation, including custom methods on private classes.
// The temporary package is removed by the upstream UNWIND-PROTECT.
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { registry, observe } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'
import { fixtureFiles, fixtureSession, prepare, compare } from './32-vm.mjs'

const args = process.argv.slice(2)
const { previous, read } = registry(args)
const path = 'environment/documentation.lsp'
const approved = new Set([...previous].filter(([, r]) => r.file === path).map(([id]) => id))
assert.equal(approved.size, 58)
const inputs = read(approved, {
  driver: resolve(args[4]), mode: 'review', sandbox: true, timeout: 10 * 60_000,
  extraSources: [...fixtureFiles, path],
})
const entries = []
for (const [id, file, raw, , , checked] of inputs.rows) {
  if (!approved.has(id)) {
    assert(!checked, id)
    continue
  }
  assert(raw && file === path, id)
  const [status, ...expected] = checked.split(' ')
  assert.equal(status, 'checked', id + ': ' + checked)
  entries.push({ id, site: file, expected })
}
assert.deepEqual(entries.map(e => e.id), [...approved])
console.log('REFERENCE', entries.length)
const s = fixtureSession()
try {
  const load = prepare(s, inputs)
  load(path)
  // Each of these programs calls SYMBOL-FUNCTION before DOCUMENTATION.
  // Only bindings absent in the measured application may remain absent.
  // If all are available the full original must pass without an exception.
  const gaps = new Set([
    'APROPOS', 'APROPOS-LIST', 'COMPILE-FILE', 'COMPILE-FILE-PATHNAME',
    'DECODE-UNIVERSAL-TIME', 'DISASSEMBLE', 'DRIBBLE', 'ENCODE-UNIVERSAL-TIME',
    'GET-DECODED-TIME', 'GET-INTERNAL-REAL-TIME', 'GET-INTERNAL-RUN-TIME', 'INSPECT',
    'LISP-IMPLEMENTATION-TYPE', 'LISP-IMPLEMENTATION-VERSION', 'LOAD', 'LONG-SITE-NAME',
    'MACHINE-INSTANCE', 'MACHINE-TYPE', 'MACHINE-VERSION', 'PROVIDE', 'REQUIRE',
    'ROOM', 'SHORT-SITE-NAME', 'SLEEP', 'SOFTWARE-TYPE', 'SOFTWARE-VERSION',
  ])
  for (const group of ['function', 'accessor', 'standard-generic-function']) {
    const list = '*cl-' + group + '-symbols*'
    const missing = observe(s, s.evaluate("(values-list (remove-if #'fboundp " + list + '))'))
    console.log('UNBOUND', group, missing.length, missing.join(' '))
    if (group !== 'function') assert.deepEqual(missing, [])
    else if (missing.length) {
      for (const name of missing) assert(gaps.has(name), 'newly unbound function ' + name)
      entries.find(e => e.id === 'DOCUMENTATION.FUNCTION.T.9').unbound = missing
    }
  }
  compare(s, 'environment', entries, [])
} finally { s.close() }
