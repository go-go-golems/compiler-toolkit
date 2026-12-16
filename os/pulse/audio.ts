// One phrase rendered to a buffer so files and synth use the same loop transport.
export const notes = [
  45, 52, 57, 60, 64, 60, 55, 52, 41, 48, 53, 57, 60, 55, 53, 48,
]
export function phrase(ctx: BaseAudioContext, bpm: number, sequence?: any) {
  if (sequence?.events) {
    const timed = sequence.seconds !== undefined
    const step = Math.round(
      (ctx.sampleRate * 240) /
        bpm /
        (timed ? 8 : Number(sequence.division.split('/')[1])),
    )
    if (
      !Number.isFinite(step) ||
      step <= 0 ||
      (!timed && step * sequence.events.length > ctx.sampleRate * 60 * 4)
    )
      throw Error('Use a phrase up to four minutes long')
    const buffer = ctx.createBuffer(
      1,
      timed
        ? Math.ceil(sequence.seconds * ctx.sampleRate)
        : step * sequence.events.length,
      ctx.sampleRate,
    )
    const data = buffer.getChannelData(0)
    sequence.events.forEach((e, n) => {
      if (!e) return
      const start = timed ? Math.round(e.start * buffer.length) : n * step
      const length = timed ? Math.round(e.length * buffer.length) : step
      for (let i = 0; i < length; i++) {
        const t = i / length,
          cycle = ((i * e.hz) / ctx.sampleRate) % 1
        const tone =
          e.wave === 'saw'
            ? cycle * 2 - 1
            : e.wave === 'square'
              ? cycle < 0.5
                ? 1
                : -1
              : e.wave === 'triangle'
                ? 1 - 4 * Math.abs(cycle - 0.5)
                : Math.sin(cycle * Math.PI * 2)
        data[start + i] +=
          tone * e.level * Math.min(1, t * 40) * (1 - t) ** e.decay
      }
    })
    return buffer
  }
  const step = Math.round((ctx.sampleRate * 30) / bpm) // eighth notes
  const buffer = ctx.createBuffer(1, step * notes.length, ctx.sampleRate)
  const out = buffer.getChannelData(0)
  notes.forEach((midi, n) => {
    const hz = 440 * 2 ** ((midi - 69) / 12)
    for (let i = 0; i < step; i++) {
      const t = i / step,
        phase = (2 * Math.PI * hz * i) / ctx.sampleRate
      const env = Math.min(1, t * 40) * (1 - t) ** 2
      const tone =
        0.5 * Math.sin(phase) +
        0.24 * Math.sin(2 * phase) +
        0.16 * Math.sin(5 * phase)
      out[n * step + i] = tone * env
    }
  })
  return buffer
}

export class Player {
  node?: AudioWorkletNode
  sequence: any
  revision: number
  values: any
  constructor(public session: any) {
    this.ctx = session.context ?? new AudioContext()
    this.dry = this.ctx.createGain()
    this.wet = this.ctx.createGain()
    this.master = this.ctx.createGain()
    this.input = this.ctx.createAnalyser()
    this.output = this.ctx.createAnalyser()
    this.sequence = session.sequence
    this.revision = session.id
    this.values = { ...session.values }
  }
  update(name: string, value: number) {
    this.values[name] = value
    this.node?.port.postMessage({ type: 'set', id: this.revision, name, value })
  }
  ctx: AudioContext
  dry: GainNode
  wet: GainNode
  master: GainNode
  input: AnalyserNode
  output: AnalyserNode
  src?: AudioBufferSourceNode
  started = 0
  duration = 0
  stopped = false
  cancelReady?: () => void

  bypass(on: boolean) {
    const now = this.ctx.currentTime
    // Ramp over a render quantum to soften switching edges.
    for (const [gain, target] of [
      [this.dry.gain, +on],
      [this.wet.gain, +!on],
    ] as const) {
      gain.cancelAndHoldAtTime(now)
      gain.linearRampToValueAtTime(target, now + 128 / this.ctx.sampleRate)
    }
  }
  stop() {
    if (this.stopped) return
    this.cancelReady?.()
    this.stopped = true
    if (this.src?.buffer) {
      try {
        this.src.stop()
      } catch {
        /* not yet started */
      }
    }
    this.src?.disconnect()
    this.node?.disconnect()
    this.node?.port.close()
    this.master.disconnect()
    if (!this.session.context) void this.ctx.close()
  }
  async start(
    url: string,
    module: WebAssembly.Module,
    file: File | null,
    bpm: number,
    volume: number,
    dry: boolean,
    fail: (message: string) => void,
  ) {
    const ctx = this.ctx
    await ctx.resume()
    if (!this.session.context) await ctx.audioWorklet.addModule(url)
    if (this.stopped) return
    const buffer = file
      ? await ctx.decodeAudioData(await file.arrayBuffer())
      : phrase(ctx, bpm, this.sequence)
    if (this.stopped) return
    const node = new AudioWorkletNode(ctx, 'pulse', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions: {
        module,
        id: this.revision,
        controls: this.session.controls,
        values: this.values,
        initial: this.session.initial,
      },
    })
    this.node = node
    const src = ctx.createBufferSource()
    this.src = src
    src.buffer = buffer
    src.loop = true
    this.duration = buffer.duration
    this.master.gain.value = volume
    this.dry.gain.value = +dry
    this.wet.gain.value = +!dry
    this.input.channelCountMode = 'explicit'
    this.input.channelCount = 1
    src.connect(this.input)
    this.input.connect(this.dry).connect(this.master)
    this.input
      .connect(node)
      .connect(this.output)
      .connect(this.wet)
      .connect(this.master)
    this.master.connect(ctx.destination)
    node.onprocessorerror = () => fail('Audio processor failed')
    await new Promise<void>((resolve, reject) => {
      this.cancelReady = () => reject(Error('Playback cancelled'))
      node.port.onmessage = ({ data }) => {
        if (data.type === 'stats') this.session.stats(data)
        else if (data.type === 'ready') resolve()
        else {
          reject(Error(data.error))
          fail(data.error)
        }
      }
    })
    if (this.stopped) return
    this.started = ctx.currentTime
    this.cancelReady = undefined
    src.start(this.started)
  }
}
