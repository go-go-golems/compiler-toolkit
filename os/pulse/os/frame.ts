import { decode, expressions, between } from './language'
import { requireThat as check } from './kernel'
export const scope = JSON.stringify(
  {
    dialect: 'frame/1',
    shape: 'line',
    x: ['mul', 'i', 10],
    y: ['add', 80, ['mul', 'x', 135]],
    color: '#00a582',
  },
  null,
  2,
)
export const bars = JSON.stringify(
  {
    dialect: 'frame/1',
    shape: 'bars',
    x: ['mul', 'i', 10],
    y: ['sub', 145, ['mul', ['mul', 'x', 'x'], 420]],
    color: '#dd693a',
  },
  null,
  2,
)
export function verifyFrame(text: string) {
  const p = decode(text, 'frame', ['shape', 'x', 'y', 'color'])
  check(
    ['line', 'bars'].includes(p.shape) &&
      typeof p.color === 'string' &&
      /^#[a-f0-9]{6}$/i.test(p.color),
    'Unknown primitive or color',
  )
  const e = expressions(['i', 'x', 'rms', 'time'], 64)
  const x = e.compile(p.x),
    y = e.compile(p.y)
  function render({ samples, rms, time }) {
    check(
      Array.isArray(samples) && samples.length === 64,
      'Expected 64 samples',
    )
    const points = samples.map((n, i) => {
      const env = { i, x: between(n, -1, 1), rms, time }
      return [between(x(env), -640, 1280), between(y(env), -640, 800)]
    })
    return { points, color: p.color, shape: p.shape }
  }
  return { render, work: e.work(), primitives: 64 }
}
