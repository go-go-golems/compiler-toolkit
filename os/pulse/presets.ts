import {
  p,
  c,
  op,
  read,
  write,
  repeat,
  ret,
  block,
  fn,
  state,
  moduleOf,
  movingAverage,
  batchAverage,
} from './pulse/programs.mjs'

// Every step reads one sample and names its output y.
function mapSample(ops: object[], memory: object[] = []) {
  return moduleOf(
    memory,
    fn(
      'process',
      [],
      'unit',
      block(
        'entry',
        [],
        [c('z', 'u32', 0), repeat('done', 128, 'z', 'step')],
        ret(),
      ),
    ),
    fn(
      'step',
      [p('i', 'u32'), p('acc', 'u32')],
      'u32',
      block(
        'entry',
        [],
        [read('x', 'input', 'i'), ...ops, write('output', 'i', 'y')],
        ret('acc'),
      ),
    ),
  )
}

const gain = (k: number) =>
  mapSample([c('k', 'f32', k), op('fmul', 'y', 'x', 'k')])
function delay(length: number, feedback: number) {
  return mapSample(
    [
      c('zero', 'u32', 0),
      c('one', 'u32', 1),
      c('mask', 'u32', length - 1),
      read('pos', 'cursor', 'zero'),
      op('and', 'k', 'pos', 'mask'),
      read('old', 'ring', 'k'),
      c('feedback', 'f32', feedback),
      op('fmul', 'echo', 'old', 'feedback'),
      op('fadd', 'y', 'x', 'echo'),
      write('ring', 'k', 'y'),
      op('uadd', 'next', 'k', 'one'),
      write('cursor', 'zero', 'next'),
    ],
    [state('cursor', 'u32'), state('ring', 'f32', length)],
  )
}

export const presets = [
  {
    name: 'Comb / metal',
    note: 'A 128-sample feedback line. Listen for pitched ringing.',
    program: delay(128, 0.72),
  },
  {
    name: 'Comb / hollow',
    note: 'Negative feedback moves the resonances.',
    program: delay(256, -0.65),
  },
  {
    name: 'Comb / spring',
    note: 'A longer ring stores four audio blocks.',
    program: delay(512, 0.8),
  },
  {
    name: 'Difference',
    note: 'Subtract the previous sample to emphasize edges.',
    program: mapSample(
      [
        c('z', 'u32', 0),
        read('last', 'prev', 'z'),
        op('fsub', 'y', 'x', 'last'),
        write('prev', 'z', 'x'),
      ],
      [state('prev', 'f32')],
    ),
  },
  {
    name: 'Cubic drive',
    note: 'Subtract a cubic term to reshape loud peaks.',
    program: mapSample([
      op('fmul', 'xx', 'x', 'x'),
      op('fmul', 'xxx', 'x', 'xx'),
      op('fsub', 'soft', 'x', 'xxx'),
      op('fadd', 'y', 'soft', 'soft'),
    ]),
  },
  {
    name: 'Square / octave',
    note: 'Square the signal. A pure tone gains DC and a second harmonic.',
    program: mapSample([op('fmul', 'y', 'x', 'x')]),
  },
  ...[4, 16, 64, 128, 256, 512].map((n) => ({
    name: 'Average / ' + n,
    note: 'Slide a ' + n + '-sample window. Larger windows soften more highs.',
    program: movingAverage(n),
  })),
  {
    name: 'Batch / 512',
    note: 'Publish and hold each completed mean. Watch the staircase.',
    program: batchAverage(),
  },
  ...[1, 0.5, -1, 2].map((k) => ({
    name: 'Gain / ' + k,
    note: 'Multiply each input by ' + k + '. Try changing the f32 constant.',
    program: gain(k),
  })),
]
