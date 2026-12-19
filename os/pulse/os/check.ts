import { presets } from '../presets'
console.log('Pulse bank', presets.length)
import { Kernel, empty, requireThat } from './kernel'
async function kernelTest() {
  const k = new Kernel(),
    o = k.owner()
  let hits = 0
  k.identify = () => ({ program: 'test', revision: hits + 1 })
  k.endpoint('test', { Ping: { check: empty, run: () => ++hits } })
  const g = k.grant(o, 'a', 'test', ['Ping']),
    d = k.grant(o, 'b', 'test', ['Ping'], g)
  const denied = async (p: Promise<any>) =>
    p.then(
      () => false,
      () => true,
    )
  requireThat(await denied(k.send({ ...g }, 'Ping', null)), 'Forged grant')
  requireThat((await k.send(d, 'Ping', null)) === 1, 'Missing reply')
  requireThat(
    k.events.find((row) => row.phase === 'reply')?.revision === 1,
    'Reply lost dispatch revision',
  )
  const queued = k.send(d, 'Ping', null)
  k.revoke(g)
  requireThat(
    (await denied(queued)) && hits === 1 && !k.outstanding,
    'Revoked job ran',
  )
  k.destroy(o)
  console.log(
    'Kernel',
    hits,
    'effects,',
    k.events.length,
    'events,',
    k.outstanding,
    'pending',
  )
}
kernelTest()
import { controls, verifyUI } from './ui'
const ui = verifyUI(controls)
const counter = ui.turn('Count', 0)
requireThat(
  counter.state.count === 1 && counter.out[0][0] === 'Ping',
  'Counter',
)
function rejects(fn: Function) {
  try {
    fn()
  } catch {
    return
  }
  throw Error('Expected rejection')
}
rejects(() => verifyUI(controls.replace('Ping', 'Install')))
console.log('Event', counter)
async function installed() {
  const k = new Kernel(),
    o = k.owner()
  k.endpoint('Counter', { Ping: { check: empty, run: () => 1 } })
  const g = k.grant(o, 'UI', 'Counter', ['Ping'])
  const [method, payload] = counter.out[0]
  requireThat((await k.send(g, method, payload)) === 1, 'Event routing')
  k.destroy(o)
  console.log('Counter reply', k.events.at(-1)?.phase)
}
installed()
import { Voice } from './voice'
import { installCTK } from '../pulse/src/ctk.mjs'
async function voices() {
  const k = new Kernel(),
    owner = k.owner()
  let release
  const v = new Voice(
    k,
    async () => new Promise((res) => (release = res)),
    '',
    () => {},
  )
  const g = k.grant(owner, 'Synth', 'Audio', ['Prepare', 'Stop'])
  const p = k
    .send(g, 'Prepare', {
      wire: '{}',
      revision: 1,
      tone: 0.2,
      plan: { events: [null], division: '1/8', bpm: 120 },
    })
    .then(
      () => false,
      () => true,
    )
  await k.send(g, 'Stop', null)
  release({})
  requireThat((await p) && !v.staged && !v.live, 'Late install')
  for (const preset of presets.filter((x) =>
    ['Gain / 1', 'Average / 4'].includes(x.name),
  )) {
    const a = installCTK(JSON.stringify(preset.program))
    const instance = new WebAssembly.Instance(a.module, {})
    ;(instance.exports.process as Function)()
    console.log(preset.name, a.bytes.length)
  }
  rejects(() => installCTK('{}'))
  console.log('Stop discarded late candidate')
}
voices()
import { score, bass } from './score'
import { synth } from './synth'
async function play() {
  const k = new Kernel(),
    o = k.owner(),
    a = score(bass)
  const hits = a.plan.events.flatMap((x, i) => (x ? [i] : []))
  requireThat(hits.join() === '0,4,7,10,13', 'Bad rhythm')
  const voice = new Voice(
    k,
    async (wire) => ({ ...installCTK(wire), report: { controls: ['tone'] } }),
    '',
    () => {},
    () =>
      ({
        start: async () => {},
        master: { gain: {} },
        stop() {},
        update() {},
      }) as any,
  )
  const g = synth(
    k,
    o,
    () => ({ text: bass, revision: 1 }),
    score,
    () => {},
  )
  const token = await k.send(g, 'Play', { revision: 1 })
  await k.send(g, 'SetTone', 0.5)
  requireThat(
    voice.live.token === token && voice.live.tone === 0.5,
    'Generation changed',
  )
  console.log(
    'Score',
    hits,
    voice.live.artifact.bytes.length,
    'bytes',
    k.events
      .map((e) => (e.phase === 'dispatch' ? e.method : ''))
      .filter(Boolean),
  )
  await k.send(g, 'Stop', null)
  requireThat(!voice.live, 'Still live')
}
play()
import { scope, bars, verifyFrame } from './frame'
for (const text of [scope, bars]) {
  const frame = verifyFrame(text)
  const sample = frame.render({
    samples: Array(64).fill(0.5),
    rms: 0.5,
    time: 0,
  })
  console.log(sample.shape, frame.work, sample.points[1])
  requireThat(sample.points.length === 64, 'Wrong primitive count')
}
rejects(() =>
  verifyFrame(
    scope
      .replace('"x",\n    135', '"unknown",\n    135')
      .replace('"i"', '"forbidden"'),
  ),
)
import { aggregate, verifyAggregate } from './aggregate'
const counts = verifyAggregate(aggregate)
const batch = ['queued', 'dispatch', 'reply'].map(
  (phase, seq) => ({ phase, seq, to: 'Audio' }) as any,
)
requireThat(counts.reduce(batch)[2] === 1, 'Count all phases?')
const total = verifyAggregate(aggregate.replace('"dispatch"', '1'))
console.log('Dispatch vs all', counts.reduce([]), total.reduce(batch))
import { parseProject, connections } from './project'
import { filter } from './score'
const portable = {
  version: 'patchos/1',
  connections,
  tone: 0.44,
  programs: {
    ui: controls,
    pulse: filter(),
    score: bass,
    aggregate,
    frame: scope,
  },
}
parseProject(JSON.stringify(portable))
rejects(() => parseProject(JSON.stringify({ ...portable, grant: 1 })))
console.log('Project accepted, injected authority rejected')
import { applications } from './applications'
for (const app of applications) {
  const p = app.project.programs
  verifyUI(p.ui)
  score(p.score)
  verifyFrame(p.frame)
  verifyAggregate(p.aggregate)
}
console.log('Applications', applications.length)
import './roundtrip.mjs'
