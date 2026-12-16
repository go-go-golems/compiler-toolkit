import assert from 'node:assert/strict'
import test from 'node:test'
import { arrayRankLimit } from '../src/world/arrays.ts'
import { Heap } from '../src/world/heap.ts'
import { World } from '../src/world/world.ts'
import { reader } from '../src/world/reader.ts'
import { printer } from '../src/world/printer.ts'

test('successive reads resolve in the current package and retain separate UTF-16 occurrences', () => {
  const w = new World()
  const input = reader(w, '; test\r\n(🦉 x x) x', 'defs.lisp')
  const first = input.read()!
  assert.deepEqual(first.children.map(x => [x.file, x.start, x.end]), [
    ['defs.lisp', 9, 11], ['defs.lisp', 12, 13], ['defs.lisp', 14, 15],
  ])
  const [, a, b] = first.children
  assert.equal(a.value, b.value)
  w.current = w.makePackage('OTHER')
  assert.notEqual(input.read()!.value, a.value)
  assert.equal(input.read(), undefined)
})

test('package separators survive escaping and external references check visibility', () => {
  const w = new World(), pkg = w.makePackage('PROJECT', 'P')
  const external = pkg.intern('a:b')
  pkg.export(external)
  const input = reader(w, '(p:|a:b| p::secret :|x| #:foo #:foo cl:nil foo\\:bar |123| || :|| #:||)')
  const items = input.read()!.children.map(x => x.value)
  assert.equal(items[0], external)
  assert.equal(items[1], pkg.find('SECRET'))
  assert.equal(items[2], w.keyword('x'))
  assert.notEqual(items[3], items[4])
  assert.equal(w.symbol(items[3]).home, undefined)
  assert.equal(items[5], w.nil)
  assert.equal(items[6], w.intern('FOO:BAR'))
  assert.equal(items[7], w.intern('123'))
  assert.equal(items[8], w.intern(''))
  assert.equal(items[9], w.keyword(''))
  assert.equal(w.symbol(items[10]).name, '')
  assert.throws(() => reader(w, 'p:secret').read(), /not external/)
  assert.throws(() => reader(w, 'p:absent').read(), /not external/)
  assert.equal(pkg.find('ABSENT'), undefined)
  input.close()
})

test('readtable callbacks are synchronous and copied syntax can be inspected without reading', () => {
  const w = new World()
  let calls = 0
  const table = w.readtable.copy().case('invert')
    .macro('@', input => { calls++; return input.next() })
    .macro('!', input => input.world.heap.character(input.take()), false)
    .dispatch('z', (input, c, n) => input.world.heap.integer(BigInt(n!) + BigInt(c.length)))
    .doc(({ params }) => ({ summary: params.caseMode }))
  assert.equal(table.help().summary, 'invert')
  assert.equal(table.describe().macros.find(x => x.character === '@')?.custom, true)
  assert.equal(table.describe().dispatch.find(x => x.character === 'A')?.custom, false)
  assert.equal(table.copy().dispatch('a', input => input.world.nil)
    .describe().dispatch.find(x => x.character === 'A')?.custom, true)
  assert.equal(calls, 0)
  const input = reader(w, '@#7z x!y !🦉 (BIG small Both |UP|abc) w W')
  assert.equal(w.readtable.describe().macros.some(x => x.character === '@'), false)
  input.using(table)
  const first = input.read()!
  assert.deepEqual([first.start, first.end, first.value], [0, 4, w.heap.integer(8n)])
  assert.equal(calls, 1)
  assert.equal(input.read()!.value, w.intern('X!Y'))
  assert.equal(input.read()!.value, w.heap.character('🦉'))
  assert.deepEqual(input.read()!.children.map(x => w.symbol(x.value).name), ['big', 'SMALL', 'Both', 'UPABC'])
  table.case('preserve')
  assert.equal(input.read()!.value, w.intern('w'))
  table.case('downcase')
  assert.equal(input.read()!.value, w.intern('w'))
  input.close()
})

test('feature selection consumes skipped forms without resolving symbols or leaking labels', () => {
  const w = new World(), pkg = w.current
  const input = reader(w, '#| outer #| inner |# |# (#+missing no-package:foo #-(or A B) #1=skip ' +
    '#+(and A (not B)) #1=42 #1# #-A #.(never) #+B forgotten) #-A missing:foo').features('A')
  const values = input.read()!.children.map(x => x.value)
  assert.deepEqual(values, [w.heap.integer(42n), w.heap.integer(42n)])
  assert.equal(input.read(), undefined)
  assert.equal(w.current, pkg)
  for (const name of ['SKIP', 'NEVER', 'FORGOTTEN']) assert.equal(pkg.find(name), undefined)
  assert.throws(() => reader(w, '#.(danger)').read(), /read-time evaluation is disabled/)
})

test('quotation records synthetic head ranges and nested comma depth', () => {
  const w = new World(), ctk = w.package('CTK')
  const input = reader(w, "'x #'car `(a ,b ,@c ,.d `(,,e))")
  const q = input.read()!
  assert.equal(q.children[0].value, w.cl('QUOTE'))
  assert.deepEqual(q.children.map(x => [x.start, x.end]), [[0, 1], [1, 2]])
  const f = input.read()!
  assert.equal(f.children[0].value, w.cl('FUNCTION'))
  assert.equal(f.children[0].end - f.children[0].start, 2)
  const template = input.read()!
  assert.equal(template.children[0].value, ctk.intern('QUASIQUOTE'))
  assert.deepEqual(template.children[1].children.slice(1).map(x => w.symbol(x.children[0].value).name),
    ['UNQUOTE', 'UNQUOTE-SPLICING', 'UNQUOTE-NSPLICING', 'QUASIQUOTE'])
  assert.throws(() => reader(w, ',x').read(), /outside backquote/)
  input.close()
})

test('radix, ratios, decimal points, exponent markers and complex components survive stress collection', () => {
  const h = new Heap({ stress: true, verify: true }), w = new World(h)
  const input = reader(w, '(#b-10 #o17 #xFF #36r-Z #16r10000000000000001 #x9/c -2/4 5. ' +
    '1+ .5 1.25d2 3s0 -0l0 #c(4/2 0) #C(1/3 2.25d0))')
  const items = input.read()!.children
  const v = items.map(x => x.value)
  h.collect()
  assert.deepEqual(v.slice(0, 5).map(x => h.integerValue(x)), [-2n, 15n, 255n, -35n, 2n ** 64n + 1n])
  assert.deepEqual(v.slice(5, 7).map(x => printer(w).print(x)), ['3/4', '-1/2'])
  assert.equal(h.integerValue(v[7]), 5n)
  assert.equal(v[8], w.cl('1+'))
  assert.deepEqual(v.slice(9, 13).map(x => h.floatFormat(x)), ['single', 'double', 'single', 'double'])
  assert.deepEqual(v.slice(9, 13).map(x => h.floatValue(x)), [0.5, 125, 3, -0])
  assert.equal(h.integerValue(v[13]), 2n)
  assert.equal(h.kind(items[13].children[0].value), 'pair')
  assert.equal(h.floatValue(h.get(v[14], 0)), 1 / 3)
  assert.equal(h.floatValue(h.get(v[14], 1)), 2.25)
  input.close()
  assert.equal(h.collect().objects, 0)
})

test('circular pairs, vector padding, repeated strings and fresh symbols keep graph topology', () => {
  const h = new Heap({ stress: true, verify: true }), w = new World(h)
  let text = '#1=#(#2=(a . #1#) #2# #3="abc" #3# #4=#:q #4# #4(#1# #2#) #6*101)'
  for (const phase of ['input', 'printed']) {
    const input = reader(w, text)
    const root = input.read()!
    h.collect()
    const [pair, again, s, same, a, b, vec, bits] = root.children
    assert.equal(pair.value, again.value)
    assert.equal(again.children.length, 0)
    assert.equal(pair.tail!.value, root.value)
    assert.equal(h.get(pair.value, 1), root.value)
    assert.equal(s.value, same.value)
    assert.equal(a.value, b.value)
    assert.equal(w.symbol(a.value).home, undefined)
    if (phase === 'input') assert.equal(vec.children.length, 2)
    assert.equal(h.length(vec.value), 4)
    assert.equal(h.get(vec.value, 0), root.value)
    assert.equal(h.get(vec.value, 3), pair.value)
    assert.equal(printer(w).print(bits.value), '#*101111')
    text = printer(w).print(root.value)
    input.close()
    assert.equal(h.collect().objects, 0)
  }
})

test('graph labels are exact identities even when adjacent integers round to the same Number', () => {
  const w = new World()
  // 2^53 and 2^53+1 share a binary64 representation. A leading zero
  // does not create a different decimal label.
  const input = reader(w, '(#9007199254740992=(a . #9007199254740992#) ' +
    '#9007199254740993=(b) #09007199254740992# #9007199254740993#)')
  const [x, y, x2, y2] = input.read()!.children.map(c => c.value)
  assert.equal(w.heap.get(x, 1), x)
  assert.equal(x, x2)
  assert.equal(y, y2)
  assert.notEqual(x, y)
  input.close()
  assert.throws(() => reader(w, '(#09007199254740992=1 #9007199254740992=2)').read(), /duplicate label/)
})

test('labels end with the form, and malformed input cannot reserve unbounded vectors or stack', () => {
  const w = new World(), input = reader(w, '#1=(X . #1#) #1#')
  const a = input.read()!
  assert.equal(a.tail!.value, a.value)
  assert.equal(w.heap.get(a.value, 1), a.value)
  assert.throws(() => input.read(), /undefined label/)
  for (const [text, pattern] of [
    ['#1=#1#', /cannot define itself/], ['(#2=A #2=B)', /duplicate label/],
    ['(a . b c)', /after dotted tail/], ['(a', /missing \)/],
    ['#2r2', /invalid digit/], ['1/0', /zero denominator/], ['#c(A 3)', /real components/],
    ['#99999999999999999999(1)', /safe integer/], ['#999999999(1)', /padding budget/],
    ['#999999999*1', /padding budget/], ['#1(1 2)', /number of vector elements/],
    ['('.repeat(arrayRankLimit + 1) + ')'.repeat(arrayRankLimit + 1), /nesting limit/],
  ] as const) assert.throws(() => reader(w, text, 'broken.lisp').read(), pattern, text)
  assert.equal(w.heap.collect().objects, 0)
})

test('standard syntax preserves escaped names, package status, case, strings and Unicode characters', () => {
  const w = new World(), h = w.heap, other = w.makePackage('lower:home')
  const internal = other.intern('x|y\\z'), external = other.intern('123')
  other.export(external)
  const symbols = ['12', '1.0', '.1', '+.1', '10e3', '.', '...', '1+', '', 'X#Z', 'a:', 'Ab', ' ', '🦉']
    .map(name => w.intern(name))
  const characters = ['\n', ' ', '\t', '\r', '\b', '\f', '🦉', '(', ')', '"', '\\', ';', '|', '#']
    .map(c => h.character(c))
  const expected = [...symbols, internal, external, w.keyword('a:b'), ...characters]
  const value = h.allocate('vector', [...expected, h.string('abc"\\\n🦉')])
  const printed = printer(w).print(value)
  const input = reader(w, printed)
  const actual = input.read()!.children.map(x => x.value)
  assert.deepEqual(actual.slice(0, -1), expected)
  assert.equal(h.text(actual[actual.length - 1]), 'abc"\\\n🦉')
  assert.equal(input.read(), undefined)
})

test('repeated identities in dotted tails and complex components survive readable output', () => {
  const w = new World(), h = w.heap
  const first = reader(w, '((x . #1=(y z)) #1# #2=0.125d0 #C(#2# #2#))')
  const text = printer(w).print(first.read()!.value)
  first.close()
  const second = reader(w, text)
  const [list, tail, real, complex] = second.read()!.children
  assert.equal(h.get(list.value, 1), tail.value)
  assert.equal(h.get(complex.value, 0), real.value)
  assert.equal(h.get(complex.value, 1), real.value)
  second.close()
})

test('a form can change syntax, skip typed literals or share a pending label across recursive callbacks', () => {
  const w = new World(new Heap({ verify: true, stress: true }))
  const input = reader(w, 'x #+missing #P"a" #+missing #2A((1 2)) #1=(x . @#1#)')
  assert.equal(input.read()!.value, w.intern('X'))
  w.readtable = w.readtable.copy().macro('@', r => r.next())
  const cycle = input.read()!
  assert.equal(cycle.tail!.value, cycle.value)
  assert.equal(w.heap.get(cycle.value, 1), cycle.value)
  assert.equal(w.heap.collect().objects, 1)
  assert.equal(input.read(), undefined)
  assert.equal(w.heap.collect().objects, 0)
})

test('macro recursion reaches the documented boundary and implicit padding is cumulative', () => {
  const w = new World()
  w.readtable.macro('@', r => r.next())
  const nested = reader(w, '@'.repeat(arrayRankLimit) + '1')
  assert.equal(nested.read()!.value, w.heap.integer(1n))
  assert.equal(nested.read(), undefined)
  assert.throws(() => reader(w, '@'.repeat(arrayRankLimit + 1) + '1').read(), /nesting limit/)
  const page = 65536 / 8
  assert.throws(() => reader(w, '(#' + (page + 1) + '*0 #2(1))').read(), /padding budget/)
})

test('the graph scan needs labels only for repeated identities', t => {
  const w = new World(), out = printer(w)
  for (const [shape, source, all, needed] of [
    ['proper list', '(a b c d)', 4, 0],
    ['shared tail', '((a . #1=(b c)) #1#)', 5, 1],
    ['self loop', '#1=(a . #1#)', 1, 1],
  ] as const) {
    const input = reader(w, source)
    const text = out.print(input.read()!.value)
    const labels = text.match(/#[0-9]+=/g)?.length ?? 0
    assert.equal(labels, needed)
    t.diagnostic(JSON.stringify({ shape, allPairs: all, labels, characters: text.length, text }))
    input.close()
  }
})
