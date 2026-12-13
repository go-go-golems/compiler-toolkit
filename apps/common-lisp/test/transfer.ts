import type { Source } from '../src/index.ts';

// The ticket's SBCL driver prints these same forms to Lisp. Use a distinct observation
// after the inner catch so consuming a transfer at the wrong destination is visible.
export const transfer = {
  entry: 'probe',
  specials: { '*scale*': 0, '*inner*': -1, '*observed*': -1, '*calls*': 0 },
  functions: [
    { name: 'probe', params: ['mode', 'base'], body:
      ['catch', ':outer',
        ['let', ['*scale*', ['+', 'base', 10]],
          ['multiple-value-prog1',
            ['catch', ':done',
              ['unwind-protect', ['call', 'protected-call', 'mode'], ['call', 'cleanup', 'mode']]],
            ['setq', '*observed*', ['-', 0, '*observed*']]]]] },
    { name: 'protected-call', params: ['mode'], body:
      ['let', ['*scale*', ['+', '*scale*', 100]],
        ['unwind-protect', ['call', 'produce', 'mode'], ['call', 'inner-cleanup', 'mode']]] },
    { name: 'produce', params: ['mode'], body:
      ['if', ['=', 'mode', 0], ['values', '*scale*', 8],
        ['if', ['=', 'mode', 3], ['throw', ':done', ['values']],
          ['if', ['=', 'mode', 4], ['throw', ':done', ['values', 0]],
            ['if', ['=', 'mode', 5], ['values', '*scale*', -4, 3, 2, 1],
              ['throw', ':done', ['values', '*scale*', 9]]]]]] },
    { name: 'inner-cleanup', params: ['mode'], body:
      ['progn', ['setq', '*inner*', '*scale*'],
        ['if', ['=', 'mode', 6], ['throw', ':outer', ['values', -31, '*scale*', 5]],
          ['values', 111, 222]]] },
    { name: 'cleanup', params: ['mode'], body:
      ['progn', ['setq', '*observed*', '*scale*'],
        ['progn', ['catch', ':done', ['call', 'local-exit']],
          ['if', ['=', 'mode', 2], ['throw', ':outer', ['values', 71, '*scale*']],
            ['if', ['=', 'mode', 7], ['throw', ':done', ['values', 77]],
              ['if', ['=', 'mode', 8], ['throw', ':outer', ['values']],
                ['if', ['=', 'mode', 9], ['throw', ':done', ['throw', ':outer', ['values', 50]]],
                  ['values', 999, 888]]]]]]] },
    { name: 'local-exit', params: [], body:
      ['progn', ['setq', '*calls*', ['+', '*calls*', 1]],
        ['throw', ':done', ['values', 333, 444, 555]]] },
  ],
} as const satisfies Source;

// Entry inputs exercise a zero, a negative and an integer above JavaScript's exact number range.
export const bases = [0n, -23n, 9007199254740993n];
export const modes = [0n, 1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 9n];
