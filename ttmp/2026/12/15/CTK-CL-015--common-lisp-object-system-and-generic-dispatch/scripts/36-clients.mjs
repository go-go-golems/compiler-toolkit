import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { registry } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'
import { fixtureFiles, fixtureSession, prepare, compare } from './32-vm.mjs'

const args = process.argv.slice(2)
const { previous, read } = registry(args)
const direct = new Set([
  'DECLARATION.6', 'DECLARATION.10', 'PSETF.35', 'ROTATEF.35', 'COMPLEMENT.9', 'EQUALP.36',
  ...Array.from({ length: 6 }, (_, i) => 'FILE-ERROR-PATHNAME.' + (i + 1)),
])
const deferred = readFileSync(resolve(args[4], 'scripts/40-reviewed.tsv'), 'utf8').trimEnd().split('\n')
  .filter(line => line.endsWith('\tCL-015-classes')).map(line => line.split('\t')[0])
assert.deepEqual(new Set(deferred), direct)
direct.add('CONDITION-27-READER-IS-GENERIC')
const cpls = new Set([...previous].filter(([name, r]) =>
  r.chapter === 'types-and-classes' && r.origin === 'generated-or-unlocated' && /-CPL(?:\.\d+)?$/.test(name)).map(([name]) => name))
assert.equal(cpls.size, 71)
const source = 'types-and-classes/class-precedence-lists.lsp'
const inputs = read(direct, {
  driver: fileURLToPath(new URL('36-reference.lisp', import.meta.url)), mode: 'review',
  sandbox: true, timeout: 10 * 60_000,
  extraSources: [...new Set([...fixtureFiles, source, ...[...direct].map(id => previous.get(id).file)])],
})
const cases = [], generated = []
for (const [id, file, raw, , , checked, site, result] of inputs.rows) {
  const literal = direct.has(id)
  if (!literal && !cpls.has(id)) {
    assert(!checked && !result, id)
    continue
  }
  const record = previous.get(id)
  assert.equal(record.state, 'pending')
  if (literal) assert(file === record.file && raw && !site && !result)
  else assert(!checked && !raw && site.startsWith(source + '@'))
  const [status, ...expected] = (literal ? checked : result).split(' ')
  assert.equal(status, 'checked', id + ': ' + (checked || result))
  const entry = { id, site: site || file, expected, chapter: record.chapter }
  if (literal) cases.push(entry)
  else generated.push(entry)
}
assert.deepEqual(new Set(cases.map(e => e.id)), direct)
assert.deepEqual(new Set(generated.map(e => e.id)), cpls)
console.log('REFERENCE', cases.length, 'GENERATED', generated.length)
const files = {}
for (const name of ['class-precedence-lists.txt', 'file-error.txt']) {
  assert(inputs.fileset.has(name))
  files[name] = Uint8Array.from(inputs.fileset.get(name))
}
const s = fixtureSession(files)
try {
  const load = prepare(s, inputs)
  load('auxiliary/ansi-aux.lsp', [340, 343], [859, 865])
  load('data-and-control-flow/equalp.lsp', [285, 285])
  // As in CL-013, retain the exact condition declarations. The wrapper
  // macro also registers a separate series of generic condition tests.
  const conditions = inputs.sources.get('conditions/define-condition.lsp').split('\n').slice(627, 634).join('\n')
  assert.equal(conditions.match(/define-condition-with-tests/g).length, 2)
  s.evaluate(conditions.replaceAll('define-condition-with-tests', 'define-condition'))
  for (const { id, site } of cases) {
    const text = inputs.sources.get(site)
    const at = text.toLowerCase().indexOf('(deftest ' + id.toLowerCase() + '\n')
    assert(at >= 0, id)
    const input = s.source(text.slice(at), site)
    try { s.evaluate(input.read()) } finally { input.close() }
  }
  const errors = []
  s.output(msg => errors.push([source, msg]))
  // The only #. in this pinned file iterates over the standard list
  // of class symbols to construct LIST method specifications.
  s.readEval()
  try { load(source) } finally { s.readEval(false) }
  let output = ''
  s.output(msg => { output += msg })
  compare(s, 'types-and-classes', [...cases, ...generated], errors)
  if (output) console.log('CPL-NOTE', JSON.stringify(output))
  // STRING-CPL.2 may pass via the upstream indirect-instance branch.
  // Exercise its actual dispatch separately without adding an identity.
  const expected = '(string vector array sequence t)'
  const [ordered] = s.evaluate("(is-noncontiguous-sublist-of '" + expected + ' (class-precedence-list-foo "abcd"))')
  assert.equal(ordered, s.world.t)
  console.log('STRING-LITERAL-ORDER', expected)
} finally { s.close() }
