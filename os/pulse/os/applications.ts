import { controls } from './ui'
import { bass, filter } from './score'
import { scope, bars } from './frame'
import { aggregate } from './aggregate'
import { connections, type Project } from './project'

export const defaults = {
  ui: controls,
  score: bass,
  pulse: filter(),
  frame: scope,
  aggregate,
}
function project(programs: Partial<typeof defaults>, tone = 0.18): Project {
  return {
    version: 'patchos/1',
    connections,
    programs: { ...defaults, ...programs },
    tone,
  }
}
const change = (text: string, patch: object) =>
  JSON.stringify({ ...JSON.parse(text), ...patch }, null, 2)
export const glass = change(bass, {
  bpm: 135,
  wave: 'triangle',
  hit: 1,
  pitch: ['add', 60, ['mul', ['mod', 'i', 4], 3]],
  decay: 4,
})
export const denials = change(aggregate, { increment: 'denied' })
const tally = change(controls, {
  view: [
    ['button', 'Add pair', 'Pair'],
    ['button', 'Clear tally', 'Clear'],
    ['label', 'Total', 'count'],
  ],
  events: {
    Pair: [
      ['set', 'count', ['add', 'count', 2]],
      ['send', 'Ping'],
    ],
    Clear: [['set', 'count', 0]],
  },
})
export const applications = [
  {
    title: 'Bass sequence',
    kind: 'score',
    problem:
      'Which five steps sound? Press Play and follow the outline. Change the hit multiplier from 5 to 3, then Verify and Apply.',
    project: project({}),
  },
  {
    title: 'Glass staircase',
    kind: 'score',
    problem:
      'How does a repeating pitch pattern work? Press Play. Change the pitch modulus from 4 to 3 and listen for the earlier return to the first note.',
    project: project({ score: glass, frame: bars }, 0.6),
  },
  {
    title: 'Filter memory',
    kind: 'pulse',
    problem:
      'How does the previous output affect a sample? Press Play, sweep Tone and compare Wet with Bypassed. Find the read and write of last in step.',
    project: project({ score: change(bass, { wave: 'square', hit: 1 }) }, 0.03),
  },
  {
    title: 'Signal energy',
    kind: 'frame',
    problem:
      'Why do negative samples produce upward bars? Play the phrase and inspect x × x. Replace the inner multiplication with x and compare the two displays.',
    project: project(
      {
        frame: bars,
        score: change(bass, { wave: 'sine', hit: 1, decay: 0.5 }),
      },
      0.8,
    ),
  },
  {
    title: 'Pair counter',
    kind: 'ui',
    problem:
      'How many requests does one click send? Select Add pair twice. Compare Total with the Ping requests in System Inspector. Clear tally changes only local state.',
    project: project({ ui: tally }),
  },
  {
    title: 'Permission audit',
    kind: 'aggregate',
    problem:
      'Which service denies Play? Open Grants, revoke Synth and press Play. Return to System Inspector and compare the Synth count with the denied rows.',
    project: project({ aggregate: denials }),
  },
]
