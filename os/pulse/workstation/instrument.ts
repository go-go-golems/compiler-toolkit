import { registerSynth } from './programs'
import { broker, stream } from './runtime'
import { Player } from '../audio'
import { filter } from '../os/score'
import { between, integer } from '../os/language'
import { policy, requireThat as check } from '../os/kernel'
import { call, source, spawn } from '../os/host'
import {
  service,
  expose,
  dispose,
  evaluate,
  valid,
  verifyScoreIndices,
} from './runtime'
export function renderScore(program, params, bpm) {
  verifyScoreIndices(program)
  for (const param of program.params ?? [])
    check(
      valid(param.type, params[param.key]),
      'Invalid score parameter ' + param.key,
    )
  const { limits, ticksPerBeat, code } = program.wire
  const events: any[] = []
  between(bpm, 40, 240)
  const ticks = integer(limits.maxTicks, 1, Number.MAX_SAFE_INTEGER)
  const seconds =
    (ticks * 60) / integer(ticksPerBeat, 1, Number.MAX_SAFE_INTEGER) / bpm
  check(seconds <= policy.seconds, 'Score too long')
  const fuel = { left: integer(limits.maxWork, 1, policy.work) }
  function run(code, env) {
    for (const [op, a, b, c, d] of code) {
      check(--fuel.left >= 0, 'Score work exceeded')
      const x = evaluate(a, env)
      if (op === 'repeat') {
        integer(x, 0, integer(b, 0, policy.work))
        for (let i = 0; i < x; i++) {
          check(--fuel.left >= 0, 'Repeat work exceeded')
          run(c, { ...env, ['index' + d]: i })
        }
      } else if (op === 'if') run(x ? b : c, env)
      else {
        check(
          op === 'emitNote' &&
            events.length < Math.min(limits.maxNotes, policy.steps),
          'Note limit',
        )
        const { tick, duration, midi, wave, velocity } = x
        integer(tick, 0, ticks - 1)
        integer(duration, 1, ticks - tick)
        integer(midi, 0, 127)
        check(
          ['saw', 'sine', 'triangle', 'square'].includes(wave),
          'Unknown waveform',
        )
        events.push({
          start: tick / ticks,
          length: duration / ticks,
          hz: 440 * 2 ** ((midi - 69) / 12),
          wave,
          level: between(velocity, 0, 1),
          decay: 1.5,
        })
      }
    }
  }
  run(code, { params, fuel })
  return { seconds, events }
}
let context: AudioContext | undefined, processor: Promise<void> | undefined
export function unlock() {
  context ??= new AudioContext()
  return context.resume()
}
async function setup() {
  await context!.audioWorklet.addModule(
    'data:text/javascript;charset=utf-8,' +
      encodeURIComponent(await source('processor')),
  )
}
export async function compile(wire, signal?, trial?) {
  const worker = await spawn('compiler')
  try {
    return await call(worker, { wire, trial }, signal)
  } finally {
    worker.terminate()
  }
}
type Voice = {
  compiler?: ReturnType<typeof broker.grant>
  serial: number
  active?: Player
  pending?: Player
  stats?: any
  receivedMs?: number
  tone: number
  artifact?: any
  error?: string
}
const voices = new Map<number, Voice>()
// One bounded presentation feed per subscription. Audio work stays on the worklet.
function scopeStream(name) {
  return stream(name, 'scope', (owner, notify) => {
    const samples = new Float32Array(128) // frame/1 waveform input
    const frame = setInterval(() => {
      const v = voices.get(owner.id),
        p = v?.active
      samples.fill(0)
      p?.output.getFloatTimeDomainData(samples)
      notify({
        samples: Array.from(samples),
        rate: p?.ctx.sampleRate ?? 0,
        bytes: v?.artifact?.bytes.length ?? 0,
        blocks: v?.stats?.blocks ?? 0,
        error: v?.error ?? '',
      })
    }, 1000 / policy.frames)
    const stats = setInterval(() => {
      const player = voices.get(owner.id)?.active
      player?.node?.port.postMessage({ type: 'stats', id: player.revision })
    }, 1000 / policy.telemetry)
    return () => {
      clearInterval(frame)
      clearInterval(stats)
    }
  })
}
function stop(v: Voice) {
  v.serial++
  v.pending?.stop()
  v.active?.stop()
  v.active = v.pending = undefined
}
function get(c) {
  const id = c.owner.id
  if (!voices.has(id)) {
    const voice = { serial: 0, tone: 0.18 }
    voices.set(id, voice)
    dispose.get(id)!.add(() => {
      stop(voice)
      voices.delete(id)
    })
  }
  return voices.get(id)!
}
async function play(x, c, file?: File) {
  check(context?.state === 'running', 'Enable audio from the desktop')
  const v = get(c),
    id = ++v.serial
  v.pending?.stop()
  v.tone = between(x.tone, 0.01, 1)
  const sequence = file ? null : renderScore(x.score, x.params, x.bpm)
  const wire = x.effect ? JSON.stringify(x.effect.wire) : filter()
  const [artifact] = await Promise.all([
    broker.send(
      (v.compiler ??= broker.grant(c.owner, 'audio service', 'compiler', [
        'compile',
      ])),
      'compile',
      { wire },
      c,
    ),
    (processor ??= setup().catch((e) => {
      processor = undefined
      throw e
    })),
  ])
  const module = await WebAssembly.compile(artifact.bytes)
  const live = () => !c.signal.aborted && v.serial === id
  check(live(), 'Superseded')
  const player = new Player({
    context,
    sequence,
    id,
    controls: artifact.report.controls,
    initial: [],
    values: { tone: v.tone },
    stats: (data) => {
      if (v.active === player) {
        v.stats = data
        v.receivedMs = performance.now()
      }
    },
  })
  v.pending = player
  const cancel = () => player.stop()
  c.signal.addEventListener('abort', cancel, { once: true })
  try {
    await player.start('', module, file ?? null, x.bpm, 0, false, (message) => {
      if (v.active === player) {
        stop(v)
        v.error = message
      }
    })
    check(live(), 'Superseded')
    v.active?.stop()
    v.stats = undefined
    v.receivedMs = undefined
    v.active = player
    v.pending = undefined
    v.error = ''
    v.artifact = artifact
    player.master.gain.value = 0.15
    return { status: 'Playing', bytes: artifact.bytes.length, id }
  } catch (e) {
    cancel()
    throw e
  } finally {
    c.signal.removeEventListener('abort', cancel)
  }
}
const controls = {
  stop: (_, c) => {
    stop(get(c))
    return { status: 'Stopped' }
  },
  setParam: ({ value }, c) => {
    const v = get(c)
    v.tone = between(value, 0.01, 1)
    v.pending?.update('tone', value)
    v.active?.update('tone', value)
    return {}
  },
}
registerSynth(
  {
    ...controls,
    scope: scopeStream('synth'),
    play: (x, c) => play(x, c),
  },
  renderScore,
  async ({ build, input }, c, emit) => {
    const result = await play(
      {
        score: build.ir,
        params: input.params,
        bpm: input.bpm,
        tone: input.tone,
      },
      c,
    )
    const v = get(c),
      player = v.active!
    const timer = setInterval(
      () =>
        player.node?.port.postMessage({ type: 'stats', id: player.revision }),
      1000 / policy.telemetry,
    )
    emit({ at: Date.now(), ...result })
    return {
      stop() {
        clearInterval(timer)
        if (v.active === player) stop(v)
      },
      stats: () => ({
        playing: v.active === player,
        wasmBytes: result.bytes,
        blocks: v.active === player ? (v.stats?.blocks ?? 0) : 0,
        error: v.error,
      }),
    }
  },
)
service('player', {
  ...controls,
  scope: scopeStream('player'),
  async play(x, c) {
    check(x.file instanceof Blob, 'Expected an audio file')
    await unlock()
    c.signal.throwIfAborted()
    return play(x, c, x.file)
  },
})
expose('player')
export const instruments = () =>
  Array.from(voices, ([owner, v]) => ({
    owner,
    live: !!v.active,
    stats: v.stats,
    revision: v.active?.revision,
    receivedMs: v.receivedMs,
    bytes: v.artifact?.bytes.length,
    error: v.error,
  }))

service('compiler', {
  compile: ({ wire, trial, profile }, c) => {
    // IR Studio runs the same one-second A4 test for each compilation.
    if (typeof profile === 'boolean') {
      const rate = 48000
      trial = {
        rate,
        profile,
        values: {},
        samples: Float32Array.from(
          { length: rate },
          (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate) * 0.5,
        ),
      }
    }
    return compile(wire, c.signal, trial)
  },
})
expose('compiler', 'compile')
export function releaseAudio(id: number) {
  const v = voices.get(id)
  if (v) stop(v)
}
