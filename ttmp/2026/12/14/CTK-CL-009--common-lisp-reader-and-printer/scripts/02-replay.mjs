// Register the pinned suite via CTK-CL-004 with an empty list of approved evaluations.
// Inspect only. Never execute an expression solely because it parsed successfully.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { World, reader, printer } from '@go-go-golems/ctk-common-lisp'

const [cache, coverage, register, history] = process.argv.slice(2)
const baseline = JSON.parse(readFileSync(join(coverage, 'sources/ansi-registry.json')))
const archive = join(cache, 'archives', 'ansi-test-' + baseline.revision + '.tar.gz')
assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'),
  '751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9')
const lines = path => readFileSync(path, 'utf8').trimEnd().split('\n')
const previous = new Map(lines(history).slice(1).map(row => {
  const fields = row.split('\t')
  return [fields[0], { origin: fields[3], blocker: fields[6] }]
}))
assert.equal(previous.size, baseline.registered)
const world = new World()
const h = world.heap
const output = printer(world)

// Test graph topology in both directions. Care is required for fresh, uninterned names.
function equivalent(a, b) {
  const forward = new Map(), reverse = new Map(), todo = [[a, b]]
  while (todo.length) {
    const [x, y] = todo.pop()
    const kind = h.kind(x)
    assert.equal(h.kind(y), kind)
    if (kind === 'character' || kind === 'fixnum' || (kind === 'symbol' && world.symbol(x).home)) {
      assert.equal(y, x)
      continue
    }
    if (forward.has(x)) {
      assert.equal(forward.get(x), y)
      continue
    }
    assert(!reverse.has(y))
    forward.set(x, y)
    reverse.set(y, x)
    switch (kind) {
      case 'symbol':
        assert.equal(world.symbol(y).home, undefined)
        assert.equal(world.symbol(y).name, world.symbol(x).name)
        break
      case 'string': assert.equal(h.text(x), h.text(y)); break
      case 'integer': assert.equal(h.integerValue(x), h.integerValue(y)); break
      case 'ratio':
        for (const i of [0, 1]) assert.equal(h.integerValue(h.get(x, i)), h.integerValue(h.get(y, i)))
        break
      case 'float':
        assert.equal(h.floatValue(x), h.floatValue(y))
        assert.equal(h.floatFormat(x), h.floatFormat(y))
        break
      default:
        assert(['pair', 'vector', 'bit-vector', 'complex'].includes(kind))
        assert.equal(h.length(x), h.length(y))
        for (let i = 0; i < h.length(x); i++) todo.push([h.get(x, i), h.get(y, i)])
    }
  }
}

function classify(error, source) {
  const offset = Number(error.message.split(':')[1])
  if (error.message.endsWith('unexpected dispatch prefix')) return 'numeric dispatch ' + source[offset - 1].toUpperCase()
  const message = error.message.replace(/^<string>:\d+: /, '')
  if (/unknown (?:package|key)|no such package/i.test(message)) return 'package missing'
  if (/not external/.test(message)) return 'inaccessible symbol'
  if (/unknown dispatch/.test(message)) return 'dispatch ' + message.slice(-1).toUpperCase()
  if (/read-time evaluation/.test(message)) return 'evaluation disabled'
  if (/unknown character/.test(message)) return 'character name'
  if (/float/.test(message)) return 'float'
  if (/symbol|package/.test(message)) return 'name'
  return message.split(' ').slice(0, 3).join(' ')
}

const totals = { registered: baseline.registered, read: 0, roundTrip: 0, byOrigin: {}, readerBlockers: {}, refused: {}, reasonsByOrigin: {}, examples: {}, maxDepth: 0 }
function update(rows, key, ok) {
  const group = rows[key] ??= { total: 0, read: 0 }
  group.total++
  if (ok) group.read++
}

function replay(id, file, source) {
  const { origin, blocker } = previous.get(id)
  const input = reader(world, source)
  let parsed = false
  try {
    const first = input.read()
    if (!first) throw Error('no expression')
    function observe(node, depth) {
      totals.maxDepth = Math.max(depth, totals.maxDepth)
      for (const part of node.children) observe(part, depth + 1)
      if (node.tail) observe(node.tail, depth + 1)
    }
    observe(first, 1)
    h.scope(keep => {
      const x = keep(first.value)
      if (input.read()) throw Error('multiple expressions')
      totals.read++
      parsed = true
      const second = reader(world, output.print(x))
      try {
        equivalent(x, second.read().value)
        assert.equal(second.read(), undefined)
        totals.roundTrip++
      } finally { second.close() }
    })
  } catch (error) {
    if (parsed || error instanceof RangeError || error instanceof TypeError || error.code === 'ERR_ASSERTION') {
      console.error('Unexpected reader or graph mismatch for', id, file)
      throw error
    }
    const code = classify(error, source)
    totals.refused[code] = (totals.refused[code] ?? 0) + 1
    totals.examples[code] ??= id
    const counts = totals.reasonsByOrigin[origin] ??= {}
    counts[code] = (counts[code] ?? 0) + 1
  } finally {
    input.close()
  }
  update(totals.byOrigin, origin, parsed)
  if (blocker.startsWith('reader:')) update(totals.readerBlockers, blocker, parsed)
}

const cwd = mkdtempSync(join(tmpdir(), 'ctk-cl-009-'))
try {
  execFileSync('tar', ['-xzf', archive, '--strip-components=1', '-C', cwd])
  const files = readdirSync(cwd, { recursive: true }).filter(f => f.endsWith('.lsp')).sort()
  writeFileSync(join(cwd, 'files.txt'), files.join('\n') + '\n')
  writeFileSync(join(cwd, 'approved.txt'), '')
  execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script',
    resolve(register), resolve(coverage, 'scripts/registry.lisp')], { cwd, stdio: ['ignore', 'ignore', 'inherit'] })
  const rows = lines(join(cwd, 'expressions.ndjson'))
  const seen = new Set()
  for (const line of rows) {
    const [id, file, raw, printed, , oracle] = JSON.parse(line)
    assert(!seen.has(id))
    seen.add(id)
    assert.equal(oracle, '')
    const original = previous.get(id).origin === 'original'
    if (original) assert(raw, id)
    replay(id, file, original ? Buffer.from(raw, 'latin1').toString('utf8') : printed)
  }
  assert.equal(seen.size, previous.size)
  assert.equal(totals.read, totals.roundTrip)
  assert(totals.read >= 21181, 'reader-only replay fell below the first measured CTK-CL-009 count')
  assert(totals.byOrigin.original.read >= 16795, 'lost original source coverage')
  assert.equal(h.collect().objects, 0)
  console.log('READER', JSON.stringify(totals))
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
