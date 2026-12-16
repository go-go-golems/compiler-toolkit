import { fields, requireThat as check } from './kernel'
import { decode, expressions, between } from './language'
export const controls = JSON.stringify(
  {
    dialect: 'ui/1',
    view: [
      ['button', 'Play', 'Play'],
      ['button', 'Stop', 'Stop'],
      ['slider', 'Tone', 'Tone'],
      ['status', 'Transport', ''],
      ['surface', 'Scope', ''],
      ['button', 'Count', 'Count'],
      ['label', 'Counter', 'count'],
    ],
    events: {
      Play: [['send', 'Play']],
      Stop: [['send', 'Stop']],
      Tone: [
        ['set', 'tone', 'value'],
        ['send', 'SetTone', 'tone'],
      ],
      Count: [
        ['set', 'count', ['add', 'count', 1]],
        ['send', 'Ping'],
      ],
    },
  },
  null,
  2,
)
export function verifyUI(text: string) {
  const { view, events } = decode(text, 'ui', ['view', 'events'])
  check(
    Array.isArray(view) &&
      view.length <= 256 &&
      events &&
      typeof events === 'object',
    'Invalid View',
  )
  const state = { tone: 0.18, count: 0 }
  const names = new Set<string>(),
    handlers = new Map<string, Function>()
  for (const widget of view) {
    check(Array.isArray(widget) && widget.length === 3, 'Widget tuple expected')
    const [kind, label, name] = widget
    check(
      typeof label === 'string' &&
        label.length <= 64 &&
        typeof name === 'string',
      'Bad label',
    )
    if (kind === 'label') {
      check(Object.hasOwn(state, name), 'Unknown binding')
      continue
    }
    if (['status', 'surface'].includes(kind)) {
      check(!name, 'Unexpected binding')
      continue
    }
    check(
      ['button', 'slider'].includes(kind) &&
        /^[A-Za-z]+$/.test(name) &&
        !names.has(name),
      'Invalid widget handler',
    )
    names.add(name)
    const body = events[name]
    check(
      Array.isArray(body) && body.length <= 64,
      'Missing or oversized handler',
    )
    let sends = 0
    const expr = expressions(['tone', 'count', 'value'])
    const steps = body.map((step) => {
      check(Array.isArray(step), 'Expected operation')
      const [op, key, x] = step
      if (op === 'set') {
        check(
          step.length === 3 && Object.hasOwn(state, key),
          'Unknown state field',
        )
        const evalValue = expr.compile(x)
        return (s) => {
          s[key] = evalValue(s)
        }
      }
      check(
        op === 'send' &&
          ['Play', 'Stop', 'SetTone', 'Ping'].includes(key) &&
          ++sends <= 4,
        'Invalid send',
      )
      check(
        step.length === (key === 'SetTone' ? 3 : 2),
        'Incorrect send signature',
      )
      const val = key === 'SetTone' ? expr.compile(x) : null
      return (s, out) => out.push([key, val ? between(val(s), 0.01, 1) : null])
    })
    handlers.set(name, (value: number) => {
      const s = { ...state, value: between(value, 0, 1) },
        out: any[] = []
      for (const step of steps) step(s, out)
      state.tone = between(s.tone, 0.01, 1)
      state.count = s.count
      return { state: { ...state }, out }
    })
  }
  check(fields(events, [...names]), 'Unbound handler')
  return {
    view,
    state,
    turn(name: string, value: number) {
      const f = handlers.get(name)
      check(f, 'Unknown handler')
      return f(value)
    },
  }
}
