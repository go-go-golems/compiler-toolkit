// Register the pinned suite via CTK-CL-004 with the reviewed expressions only.
// Never execute an expression solely because it parsed successfully.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Session, printer, reader, bytecodeCompiler } from '@go-go-golems/ctk-common-lisp'
import { arrayInfo, rowMajorRef } from '../../../../../../apps/common-lisp/src/world/arrays.ts'

const lines = path => readFileSync(path, 'utf8').trimEnd().split('\n')

// A ticket selects identities from the pinned metadata. Registration alone
// accepts an empty set, which cannot authorize any test body for execution.
export function registry(args) {
  const [cache, coverage, register, history] = args
  const baseline = JSON.parse(readFileSync(join(coverage, 'sources/ansi-registry.json')))
  const archive = join(cache, 'archives', 'ansi-test-' + baseline.revision + '.tar.gz')
  assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'),
    '751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9')
  const previous = new Map(lines(history).slice(1).map(row => {
    const fields = row.split('\t')
    return [fields[0], { state: fields[2], chapter: fields[1], origin: fields[3], status: fields[5], helpers: fields[10], mentions: fields[8], file: fields[4] }]
  }))
  assert.equal(previous.size, baseline.registered)
  function read(approved, { extraSources = [], driver, mode, timeout, sandbox = false } = {}) {
    for (const id of approved) {
      assert.equal(previous.get(id).state, 'pending', id)
      assert.equal(previous.get(id).origin, 'original', id)
    }
    const cwd = mkdtempSync(join(tmpdir(), 'ctk-cl-ansi-'))
    try {
      execFileSync('tar', ['-xzf', archive, '--strip-components=1', '-C', cwd])
      const files = readdirSync(cwd, { recursive: true }).filter(f => f.endsWith('.lsp')).sort()
      writeFileSync(join(cwd, 'files.txt'), files.join('\n') + '\n')
      writeFileSync(join(cwd, 'approved.txt'), [...approved].join('\n') + '\n')
      const loader = resolve(coverage, 'scripts/registry.lisp')
      // Copy the upstream sandbox before any accepted test can change it.
      const fileset = sandbox ? new Map(readdirSync(join(cwd, 'sandbox'), { withFileTypes: true })
        .filter(entry => entry.isFile()).map(entry => [entry.name, readFileSync(join(cwd, 'sandbox', entry.name))])) : undefined
      const script = driver ? [driver, loader, resolve(register), mode] : [resolve(register), loader]
      if (sandbox) { assert(driver); script.push('sandbox') }
      execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script', ...script],
        { cwd, timeout, stdio: ['ignore', 'ignore', 'inherit'] })
      const rows = lines(join(cwd, 'expressions.ndjson'))
      assert.equal(rows.length, baseline.registered)
      const aux = readFileSync(join(cwd, 'auxiliary/ansi-aux.lsp'), 'utf8')
      const sources = new Map(extraSources.map(file => {
        assert(files.includes(file), file)
        return [file, readFileSync(join(cwd, file), 'utf8')]
      }))
      return { rows: rows.map(line => JSON.parse(line)), aux, sources, fileset,
        catchSource: readFileSync(join(cwd, 'data-and-control-flow/catch.lsp'), 'utf8') }
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  }
  return { previous, read }
}

// Remove trailing powers of two from a finite IEEE significand. Use the
// declared precision even when the number can also be represented in single.
function binaryFloat(x, format) {
  const view = new DataView(new ArrayBuffer(8))
  const single = format === 'single'
  if (single) view.setFloat32(0, x)
  else view.setFloat64(0, x)
  const bits = single ? BigInt(view.getUint32(0)) : view.getBigUint64(0)
  const fraction = single ? 23n : 52n, width = single ? 8n : 11n
  const sign = bits >> (fraction + width) ? -1 : 1
  const field = (bits >> fraction) & ((1n << width) - 1n)
  let m = bits & ((1n << fraction) - 1n)
  if (field) m |= 1n << fraction
  let e = m ? (field || 1n) - (single ? 127n : 1023n) - fraction : 0n
  while (m && !(m & 1n)) { m >>= 1n; e++ }
  return 'F' + (fraction + 1n) + ':' + sign + ':' + m + ':' + e
}

// Match the CTK-CL-004 ctk-value wire format. A packet remains an array even for zero or one result.
export function observe(session, result) {
  const w = session.world, h = w.heap, active = new Set()
  function encode(word) {
    switch (h.kind(word)) {
      case 'character': return '#C' + h.characterValue(word).codePointAt(0)
      case 'string': return '#S' + [...h.text(word)].map(c => c.codePointAt(0)).join('.')
      case 'ratio': return encode(h.get(word, 0)) + '/' + encode(h.get(word, 1))
      case 'float': return binaryFloat(h.floatValue(word), h.floatFormat(word))
      case 'complex': return '#C(' + encode(h.get(word, 0)) + ',' + encode(h.get(word, 1)) + ')'
      case 'array': case 'vector': case 'bit-vector': case 'octet-vector': case 'pair': {
        if (active.has(word)) throw Error('unexpected circular value')
        active.add(word)
        const a = arrayInfo(h, word)
        let text
        if (!a) text = '(' + encode(h.get(word, 0)) + ',' + encode(h.get(word, 1)) + ')'
        else {
          const length = a.fillPointer ?? a.totalSize
          const at = i => rowMajorRef(h, word, i)
          if (a.dimensions.length !== 1)
            text = '#A[' + a.dimensions.join(',') + '](' + Array.from({ length }, (_, i) => encode(at(i))).join(',') + ')'
          else if (a.element === 'NIL') text = '#N' + length
          else if (a.element === 'CHARACTER') text = '#S' + Array.from({ length }, (_, i) => h.characterValue(at(i)).codePointAt(0)).join('.')
          else if (a.element === 'BIT') text = '#*' + Array.from({ length }, (_, i) => encode(at(i))).join('')
          else text = '#(' + Array.from({ length }, (_, i) => encode(at(i))).join(',') + ')'
        }
        active.delete(word)
        return text
      }
      // The registrar uses PRIN1-TO-STRING for symbols. Preserve qualification
      // when the returned name belongs to a different package.
      case 'symbol': return printer(w).print(word)
      case 'integer': case 'fixnum': return String(h.integerValue(word))
      default: return printer(w).print(word)
    }
  }
  return result.map(encode)
}

// A failure before VM entry means the input or the compiler is responsible.
// Probe that distinction on a fresh world with the same library definitions.
function diagnose(id, text, failure) {
  const message = failure.message.split(': ').pop()
  const inputWorld = new Session().world
  const input = reader(inputWorld, text, id)
  try {
    for (;;) {
      let form
      try { form = input.read() } catch { return ['reader', message] }
      if (!form) break
      try { bytecodeCompiler(inputWorld, form).get('bytecode') }
      catch { return ['compiler', message] }
    }
  } finally { input.close() }
  if (message.startsWith('unbound function ')) return ['missing function', message.slice('unbound function '.length)]
  if (message.startsWith('unbound variable ')) return ['missing variable', message.slice('unbound variable '.length)]
  return ['execution error', message]
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { previous, read } = registry(process.argv.slice(2))
  const approved = new Set()
  for (const [id, row] of previous) {
    if (row.status === 'verified' || row.status === 'verified-with-helper') approved.add(id)
  }
  assert.equal(approved.size, 435) // 408 verified and 27 with specialized helpers, CTK-CL-006
  for (const id of lines(join(import.meta.dirname, '05-reviewed-additions.txt')).filter(Boolean)) {
    assert(!approved.has(id), id)
    assert.equal(previous.get(id)?.status, 'blocked', id)
    approved.add(id)
  }
  // Use the first 800-case replay as an identity floor. A new success cannot replace
  // the loss of a different case. Validate membership before handing SBCL its list.
  const previouslyMatched = new Set(), cohort = new Set()
  for (const line of lines(join(import.meta.dirname, '../sources/vm-fixed-set.tsv')).slice(1)) {
    const [id, , , outcome] = line.split('\t')
    cohort.add(id)
    if (outcome === 'match') previouslyMatched.add(id)
  }
  assert.equal(cohort.size, 435 + 365)
  assert.equal(previouslyMatched.size, 766) // measured by gate tree 0f8bc540307d2b51
  assert.deepEqual(approved, cohort, 'review the source selection before changing the approved IDs')
  // LAMBDA.13 takes the function object #'notnot instead of naming NOTNOT as an operator.
  previous.get('LAMBDA.13').helpers = 'NOTNOT'

  const summary = { selected: approved.size, matched: 0, outcomes: {}, groups: {}, reasons: {}, disagreements: [] }
  const ledger = [], matches = new Set()
  function note(id, group, helpers, outcome, reason) {
    const section = summary.groups[group] ??= {}
    section[outcome] = (section[outcome] ?? 0) + 1
    summary.outcomes[outcome] = (summary.outcomes[outcome] ?? 0) + 1
    if (outcome === 'match') { summary.matched++; matches.add(id) }
    else summary.reasons[reason] = (summary.reasons[reason] ?? 0) + 1
    ledger.push([id, group, helpers, outcome, reason].join('\t'))
  }

  const { rows, aux, catchSource } = read(approved)
  // Match the existing reviewed CTK-CL-004 definitions only on explicitly selected originals.
  const helpers = new Map([
    ['CATCH.11-FN', catchSource.match(/^\(defun catch\.11-fn .*$/mi)[0]],
    ['NOTNOT', aux.match(/^\(defun notnot .*$/mi)[0]],
    ['NOTNOT-MV', '(defun notnot-mv (x) (not (not x)))'],
    ...['EQ', 'EQL', 'EQUAL', 'EQUALP'].map(op => [op + 'T', '(defun ' + op + 'T (x y) (' + op + ' x y))']),
  ])
  const seen = new Set()
  for (const [id, file, raw, , , reference] of rows) {
    if (!approved.has(id)) { assert.equal(reference, ''); continue }
    assert(!seen.has(id), id)
    seen.add(id)
    const row = previous.get(id)
    assert(raw && file.startsWith(row.chapter + '/'), id)
    const source = Buffer.from(raw, 'latin1').toString('utf8')
    const [checked, ...expected] = reference.split(' ')
    assert.equal(checked, 'checked', id)
    const specialized = row.helpers.split(',').some(x => !['-', 'NOTNOT', 'CATCH.11-FN'].includes(x))
    const group = row.status === 'blocked' ? specialized ? 'additional-with-helper' : 'additional' : row.status
    const session = new Session()
    if (row.helpers !== '-') {
      for (const helper of row.helpers.split(',')) {
        assert(helpers.has(helper), helper)
        session.evaluate(helpers.get(helper), helper)
      }
    }
    let actual
    try { actual = observe(session, session.evaluate(source, id)) }
    catch (error) {
      note(id, group, row.helpers, ...diagnose(id, source, error))
      continue
    } finally { session.close() }
    console.log('VM-PACKET\t' + id + '\t' + JSON.stringify(actual))
    if (actual.length !== expected.length || actual.some((v, i) => v !== expected[i])) {
      summary.disagreements.push({ id, expected, actual })
      note(id, group, row.helpers, 'disagreement', 'different result packet')
    } else note(id, group, row.helpers, 'match', '-')
  }
  assert.equal(seen.size, approved.size)
  summary.regressions = [...previouslyMatched].filter(id => !matches.has(id))
  summary.newlyMatched = [...matches].filter(id => !previouslyMatched.has(id))
  console.log('VM-LEDGER-BEGIN\nname\tgroup\thelpers\toutcome\treason\n' + ledger.join('\n') + '\nVM-LEDGER-END')
  console.log('VM-SUMMARY', JSON.stringify(summary))
  assert.deepEqual(summary.disagreements, [])
  assert.deepEqual(summary.regressions, [], 'lost previously matching expressions')
  // CTK-CL-012, tree 556504ede2f1f5dd, closed the last gaps in this exact reviewed set.
  assert.equal(matches.size, approved.size, 'all reviewed original expressions must match')
}
