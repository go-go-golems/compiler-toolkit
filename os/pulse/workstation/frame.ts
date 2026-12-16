import { frame, t } from './sdk'
import { policy, requireThat as check } from '../os/kernel'
import { integer } from '../os/language'
import { evaluate, valid } from './runtime'
export const waveform = frame
  .program('Waveform')
  .input('samples', t.list(t.f32, 128))
  .limits({ maxWork: 4000, maxCommands: 130 })
  .draw((b) => {
    b.pairs(b.input.field('samples'), 128, ({ a, next, i, count }) => {
      const x = (k) => k.toF32().mul(b.width).div(count.sub(1).toF32())
      const y = (k) => b.height.mul(k.clamp(-1, 1).mul(-0.45).add(0.5))
      b.line(x(i), y(a), x(i.add(1)), y(next), { color: '#85e3ca', width: 1.6 })
    })
  })
  .build()
function color(x) {
  if (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x)) return x
  check(
    x &&
      [x.r, x.g, x.b, x.a].every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
    'Invalid frame color',
  )
  return 'rgba(' + [x.r * 255, x.g * 255, x.b * 255, x.a].join(',') + ')'
}
export function paintFrame(g: CanvasRenderingContext2D, program, input) {
  const { inputs, limits, code } = program.wire
  check(
    program.dialect === 'frame/1' && valid(t.record(inputs), input),
    'Invalid frame input',
  )
  const params = {
    width: g.canvas.width,
    height: g.canvas.height,
    ...Object.fromEntries(program.params.map((p) => [p.key, p.value])),
  }
  const fuel = { left: integer(limits.maxWork, 1, policy.work) }
  const commands: Function[] = []
  function run(list, scope) {
    for (const [op, a, b, c, d] of list) {
      check(--fuel.left >= 0, 'Frame work')
      if (op === 'if') {
        run(evaluate(a, scope) ? b : c, scope)
        continue
      }
      if (['pairs', 'each'].includes(op)) {
        const items = evaluate(a, scope)
        check(Array.isArray(items) && items.length <= b, 'Frame items')
        for (let i = 0; i < items.length - Number(op === 'pairs'); i++) {
          check(--fuel.left >= 0, 'Frame loop')
          run(c, {
            ...scope,
            ['item' + d]: items[i],
            ['index' + d]: i,
            params: { ...params, next: items[i + 1], count: items.length },
          })
        }
        continue
      }
      check(
        commands.length < limits.maxCommands && op === 'draw',
        'Frame commands',
      )
      const args = evaluate(b, scope)
      if (a === 'clear') {
        const fill = color(args[0])
        commands.push(() => {
          g.fillStyle = fill
          g.fillRect(0, 0, g.canvas.width, g.canvas.height)
        })
        continue
      }
      const style = args.pop(),
        ink = color(style.color),
        width = style.width ?? 1
      check(Number.isFinite(width) && width > 0, 'Invalid width')
      const label = a === 'text' ? args.shift() : null
      const points =
        a === 'polyline' ? args[0].flatMap((p) => [p.x, p.y]) : args
      check(
        points.length <= policy.work && points.every(Number.isFinite),
        'Invalid coordinates',
      )
      const [x, y, u, v] = points
      check(
        (a === 'circle' && points.length === 3 && u >= 0) ||
          (['rect', 'line'].includes(a) && points.length === 4) ||
          (a === 'polyline' && points.length >= 4) ||
          (a === 'text' && typeof label === 'string' && points.length === 2),
        'Invalid geometry',
      )
      commands.push(() => {
        g.strokeStyle = g.fillStyle = ink
        g.lineWidth = width
        g.beginPath()
        if (a === 'text') g.fillText(label, x, y)
        else if (a === 'rect') g.fillRect(x, y, u, v)
        else if (a === 'circle') {
          g.arc(x, y, u, 0, Math.PI * 2)
          g.fill()
        } else {
          g.moveTo(x, y)
          for (let i = 2; i < points.length; i += 2)
            g.lineTo(points[i], points[i + 1])
          g.stroke()
        }
      })
    }
  }
  run(code, { input, params, fuel, geometry: true })
  for (const command of commands) command()
}
