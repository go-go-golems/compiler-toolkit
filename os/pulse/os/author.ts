import * as pulse from '../pulse/programs.mjs'
import { ops } from './language'
const fields = {
  score: [
    'steps',
    'bpm',
    'wave',
    'hit',
    'pitch',
    'level',
    'decay',
    'transpose',
    'mute',
    'notes',
  ],
  frame: ['shape', 'x', 'y', 'color'],
  aggregate: ['slots', 'index', 'increment'],
  ui: ['view', 'events'],
}
const functions = Object.fromEntries(
  Object.keys(ops).map((name) => [name, (a, b) => [name, a, b]]),
)
function builder(kind: string) {
  const tree: any = { dialect: (kind === 'aggregate' ? 'agg' : kind) + '/1' }
  const api: any = {
    build: () => tree,
    use(fn) {
      fn(api)
      return api
    },
    doc(info) {
      const d = typeof info === 'function' ? info(tree) : info
      if (d?.summary) comments.push(String(d.summary))
      return api
    },
  }
  for (const field of fields[kind])
    api[field] = (v) => {
      tree[field] = typeof v === 'function' ? v(functions) : v
      return api
    }
  if (kind === 'ui') {
    api.widget = (...args) => {
      ;(tree.view ??= []).push(args)
      return api
    }
    api.on = (event, ...body) => {
      tree.events = { ...tree.events, [event]: body }
      return api
    }
  }
  if (kind === 'score')
    api.note = (i, midi) => {
      ;(tree.notes ??= {})[i] = midi
      return api
    }
  return api
}
const comments: string[] = []
export function buildJS(run: (patch: any) => any) {
  comments.length = 0
  const factories = Object.fromEntries(
    Object.keys(fields).map((k) => [k, () => builder(k)]),
  )
  const result = run({
    ...factories,
    pulse,
    ...functions,
  })
  const text = JSON.stringify(result?.build ? result.build() : result, null, 2)
  if (!text) throw Error('Return a program from the JavaScript body')
  return { text, summary: comments.join(' · ') }
}
const literal = (v) => JSON.stringify(v)
function expr(v): string {
  return Array.isArray(v) && Object.hasOwn(ops, v[0])
    ? v[0] + '(' + v.slice(1).map(expr).join(', ') + ')'
    : literal(v)
}
function pulseSource(p) {
  const args = (...xs) => xs.map(literal).join(', ')
  const param = (x) => 'p(' + args(x.id, x.type) + ')'
  const params = (xs) => '[' + xs.map(param).join(', ') + ']'
  function op(x) {
    switch (x.op) {
      case 'const':
        return 'c(' + args(x.id, x.type, x.value) + ')'
      case 'read':
        return 'read(' + args(x.id, x.region, x.index) + ')'
      case 'write':
        return 'write(' + args(x.region, x.index, x.value) + ')'
      case 'repeat':
        return (
          'repeat(' + args(x.id, x.count, x.init, x.fn, ...x.captures) + ')'
        )
      default:
        return Array.isArray(x.args) && x.id
          ? 'op(' + args(x.op, x.id, ...x.args) + ')'
          : literal(x)
    }
  }
  const block = (b) =>
    'block(' +
    literal(b.name) +
    ', ' +
    params(b.params) +
    ', [\n      ' +
    b.ops.map(op).join(',\n      ') +
    '\n    ], ' +
    (b.term.op === 'ret'
      ? 'ret(' + args(...b.term.args) + ')'
      : literal(b.term)) +
    ')'
  const fn = (f) =>
    'fn(' +
    literal(f.name) +
    ', ' +
    params(f.params) +
    ', ' +
    literal(f.result) +
    ',\n    ' +
    f.blocks.map(block).join(',\n    ') +
    ')'
  return (
    'const {moduleOf, state, fn, p, block, c, read, write, repeat, op, ret} = patch.pulse\n\nreturn moduleOf([\n  ' +
    p.state
      .map((x) => 'state(' + args(x.name, x.type, x.length) + ')')
      .join(',\n  ') +
    '\n],\n  ' +
    p.functions.map(fn).join(',\n  ') +
    '\n)'
  )
}
export function printJS(kind: string, text: string) {
  const p = JSON.parse(text)
  if (kind === 'pulse') return pulseSource(p)
  const lines = ['return patch.' + kind + '()']
  if (kind === 'ui' && p.view.length && Object.keys(p.events).length) {
    for (const row of p.view)
      lines.push('.widget(' + row.map(literal).join(', ') + ')')
    for (const [name, body] of Object.entries<any>(p.events))
      lines.push('.on(' + [name, ...body].map(literal).join(', ') + ')')
  } else
    for (const name of fields[kind])
      if (Object.hasOwn(p, name))
        lines.push('.' + name + '(' + expr(p[name]) + ')')
  const used = Object.keys(ops).filter((name) =>
    lines.some((l) => l.includes(name + '(')),
  )
  return (
    (used.length ? 'const { ' + used.join(', ') + ' } = patch\n\n' : '') +
    lines.join('\n  ')
  )
}
export const authorDocs = (kind: string) =>
  [
    ...(fields[kind] ?? Object.keys(pulse)),
    ...Object.keys(ops),
    'doc',
    'use',
    ...(kind === 'ui' ? ['widget', 'on'] : kind === 'score' ? ['note'] : []),
  ].map((name) => ({
    name,
    info: {
      summary: Object.hasOwn(ops, name)
        ? name + '(a, b) creates an expression'
        : name === 'note'
          ? 'note(zeroBasedStep, midiOrNull)'
          : name === 'use'
            ? 'use(builder => ...) applies a fragment'
            : name === 'doc'
              ? 'doc({summary}) or doc(tree => ({summary}))'
              : kind + ' builder · ' + name,
    },
  }))
