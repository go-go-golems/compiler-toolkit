import { decode, expressions, integer, between } from './language'
import { requireThat as check, policy } from './kernel'
import * as w from '../pulse/programs.mjs'
export const bass = JSON.stringify(
  {
    dialect: 'score/1',
    steps: 16,
    bpm: 110,
    wave: 'saw',
    hit: ['lt', ['mod', ['mul', 'i', 5], 16], 5],
    pitch: ['add', 36, ['mul', ['mod', 'i', 4], 3]],
    level: 0.65,
    decay: 2,
    transpose: 0,
    mute: [],
  },
  null,
  2,
)
export function filter() {
  return JSON.stringify(
    w.moduleOf(
      [w.state('tone', 'f32'), w.state('last', 'f32')],
      w.fn(
        'process',
        [],
        'unit',
        w.block(
          'entry',
          [],
          [
            w.c('z', 'u32', 0),
            w.read('a', 'tone', 'z'),
            w.repeat('r', 128, 'z', 'step', 'a'),
          ],
          w.ret(),
        ),
      ),
      w.fn(
        'step',
        [w.p('i', 'u32'), w.p('acc', 'u32'), w.p('a', 'f32')],
        'u32',
        w.block(
          'entry',
          [],
          [
            w.c('zero', 'u32', 0),
            w.read('x', 'input', 'i'),
            w.read('prev', 'last', 'zero'),
            w.op('fsub', 'diff', 'x', 'prev'),
            w.op('fmul', 'scaled', 'diff', 'a'),
            w.op('fadd', 'y', 'prev', 'scaled'),
            w.write('last', 'zero', 'y'),
            w.write('output', 'i', 'y'),
          ],
          w.ret('acc'),
        ),
      ),
    ),
    null,
    2,
  )
}
export function score(text: string) {
  const s = decode(
    text,
    'score',
    [
      'steps',
      'bpm',
      'wave',
      'hit',
      'pitch',
      'level',
      'decay',
      'transpose',
      'mute',
    ],
    ['notes'],
  )
  const n = integer(s.steps, 1, policy.steps),
    bpm = between(s.bpm, 40, 240)
  check(
    (n * 30) / bpm <= policy.seconds &&
      ['saw', 'sine', 'triangle', 'square'].includes(s.wave),
    'Unsupported phrase',
  )
  integer(s.transpose, -72, 72)
  check(Array.isArray(s.mute) && s.mute.length <= n, 'Mute list')
  s.mute.forEach((i) => integer(i, 0, n - 1))
  const notes = Object.hasOwn(s, 'notes') ? s.notes : {}
  check(
    notes && typeof notes === 'object' && !Array.isArray(notes),
    'Expected note overrides',
  )
  for (const [key, value] of Object.entries(notes)) {
    check(String(integer(+key, 0, n - 1)) === key, 'Expected step index')
    if (value !== null) integer(value as number, 24, 96)
  }
  const e = expressions(['i'], n)
  const hit = e.compile(s.hit),
    pitch = e.compile(s.pitch),
    level = e.compile(s.level),
    decay = e.compile(s.decay)
  const events = Array.from({ length: n }, (_, i) => {
    if (s.mute.includes(i)) return null
    const midi = Object.hasOwn(notes, i)
      ? notes[i]
      : hit({ i })
        ? integer(pitch({ i }) + s.transpose, 24, 96)
        : null
    if (midi === null) return null
    return {
      hz: 440 * 2 ** ((midi - 69) / 12),
      wave: s.wave,
      level: between(level({ i }), 0, 1),
      decay: between(decay({ i }), 0.25, 8),
    }
  })
  return {
    wire: filter(),
    plan: { events, bpm, division: '1/8' },
    work: e.work(),
  }
}
