import { defaults } from './applications'

import { Kernel, policy, empty, requireThat as check } from './kernel'
import { spawn, call, source } from './host'

import { Voice } from './voice'
import { synth } from './synth'
export class Rack {
  k = new Kernel()
  owner = this.k.owner()
  workers = new Map<string, Worker>()
  score = { text: defaults.score, revision: 1, override: null as string | null }
  programs: Record<string, string> = { ...defaults }
  revisions: Record<string, number> = {
    score: 1,
    ui: 1,
    pulse: 1,
    frame: 1,
    aggregate: 1,
  }
  compiled: any
  plan: any
  uiGrant: any
  ui: any
  async verify(kind: string, text: string, signal?: AbortSignal) {
    if (kind === 'pulse') return this.rpc('compiler', { wire: text }, signal)
    if (kind === 'score') return this.rpc('score', text, signal)
    return this.rpc(kind, { text, apply: false }, signal)
  }
  async apply(kind: string, text: string) {
    const checked = await this.verify(kind, text)
    check(!this.closed, 'Closed')
    if (kind === 'pulse' || kind === 'score') {
      if (kind === 'score') this.plan = checked.plan
      else this.compiled = checked
      this.score = {
        revision: this.score.revision + 1,
        text: kind === 'score' ? text : this.score.text,
        override: kind === 'pulse' ? text : this.score.override,
      }
    } else {
      const result = await this.rpc(kind, {
        text,
        apply: true,
        tone: this.ui.state.tone,
      })
      if (kind === 'ui') this.ui = result
      if (kind === 'aggregate') this.counts = result.values
    }
    this.programs[kind] = text
    this.revisions[kind]++
    this.update()
    if (
      (kind === 'score' || kind === 'pulse') &&
      (this.voice.live || this.status === 'Preparing')
    )
      await this.k.send(this.grant, 'Play', { revision: this.score.revision })
    return checked
  }
  voice: Voice
  grant: any
  ping: any
  status = 'Stopped'
  error = ''
  closed = false
  lifetime = new AbortController()
  constructor(
    public update: () => void,
    public project?: import('./project').Project,
  ) {
    if (project) {
      this.programs = { ...project.programs }
      this.score.text = project.programs.score
      if (project.programs.pulse !== defaults.pulse)
        this.score.override = project.programs.pulse
    }
  }
  rpc(name: string, input: any, signal?: AbortSignal) {
    return call(this.workers.get(name)!, input, signal ?? this.lifetime.signal)
  }
  draw: (data: any) => void = () => {}
  frames = 0
  counts: number[] = []
  dropped = 0
  telemetry: any
  private poll: any
  private timer: any
  frameGrant: any
  async init() {
    for (const name of ['ui', 'score', 'frame', 'aggregate', 'compiler']) {
      const worker = await spawn(name)
      if (this.closed) {
        worker.terminate()
        return
      }
      this.workers.set(name, worker)
    }
    const url =
      'data:text/javascript;charset=utf-8,' +
      encodeURIComponent(await source('processor'))
    this.voice = new Voice(
      this.k,
      async (wire, signal) => {
        const a = await this.rpc('compiler', { wire }, signal)
        return { ...a, module: await WebAssembly.compile(a.bytes) }
      },
      url,
      (msg) => {
        if (msg) this.error = msg
        this.update()
      },
    )
    this.grant = synth(
      this.k,
      this.owner,
      () => this.score,
      (text, signal) => this.rpc('score', text, signal),
      (phase) => {
        this.status = phase
        this.update()
      },
    )
    this.k.endpoint('Counter', { Ping: { check: empty, run: () => 1 } })
    this.ping = this.k.grant(this.owner, 'UI', 'Counter', ['Ping'])
    await this.rpc('frame', { text: this.programs.frame, apply: true })
    this.k.endpoint('Graphics', {
      Snapshot: {
        check: (x) =>
          x.token === this.voice.live?.token && x.samples.length === 64,
        run: (x, c) => this.rpc('frame', x, c.signal),
      },
    })
    this.frameGrant = this.k.grant(this.owner, 'Audio', 'Graphics', [
      'Snapshot',
    ])
    let busy = false
    const data = new Float32Array(256)
    this.timer = setInterval(
      async () => {
        const live = this.voice.live
        if (!live || busy || !this.k.valid(this.frameGrant)) return
        busy = true
        try {
          const a = live.player.output
          if (a.fftSize !== 256) a.fftSize = 256
          a.getFloatTimeDomainData(data)
          const samples = Array.from({ length: 64 }, (_, i) => data[i * 4])
          const rms = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / 64)
          const list = await this.k.send(this.frameGrant, 'Snapshot', {
            samples,
            rms,
            time: live.player.ctx.currentTime,
            token: live.token,
          })
          if (this.voice.live === live && this.k.valid(this.frameGrant)) {
            this.draw(list)
            this.frames++
          }
        } catch (e) {
          if (this.voice.live === live)
            this.error = String(e).replace(/^(Error: )+/, '')
        } finally {
          busy = false
        }
      },
      Math.ceil(1000 / policy.frames),
    )
    this.counts = (
      await this.rpc('aggregate', {
        text: this.programs.aggregate,
        apply: true,
      })
    ).values
    const queue: any[] = []
    this.k.endpoint('Telemetry', {
      Reduce: {
        check: (m) => Array.isArray(m.rows) && m.rows.length <= policy.history,
        run: (m, c) => this.rpc('aggregate', m, c.signal),
      },
    })
    this.telemetry = this.k.grant(this.owner, 'Inspector', 'Telemetry', [
      'Reduce',
    ])
    this.k.identify = (name) => {
      const program =
        {
          UI: 'ui',
          Synth: 'score',
          Audio: 'pulse',
          Graphics: 'frame',
          Telemetry: 'aggregate',
        }[name] ?? ''
      return { program, revision: this.revisions[program] || 0 }
    }
    this.k.observe = (row) => {
      if (row.to === 'Telemetry' || row.owner !== this.owner.id) return
      if (queue.length >= policy.history) {
        queue.shift()
        this.dropped++
      }
      const { detail, ...metadata } = row
      queue.push(metadata)
    }
    let reading = false
    this.poll = setInterval(async () => {
      if (reading || !queue.length || !this.k.valid(this.telemetry)) return
      reading = true
      try {
        this.counts = await this.k.send(this.telemetry, 'Reduce', {
          rows: queue.splice(0),
        })
      } catch (e) {
        this.error = String(e).replace(/^(Error: )+/, '')
      } finally {
        reading = false
        this.update()
      }
    }, 1000 / policy.telemetry)
    this.plan = (await this.verify('score', this.programs.score)).plan
    this.compiled = await this.verify('pulse', this.programs.pulse)
    this.k.endpoint('UI', {
      Event: {
        check: (x) => typeof x.name === 'string' && Number.isFinite(x.value),
        run: async (m, c) => {
          const turn = await this.rpc('ui', m, c.signal)
          check(!this.closed, 'Closing')
          this.ui.state = turn.state
          this.update()
          await Promise.all(
            turn.out.map(([method, x]) =>
              this.k.send(
                method === 'Ping' ? this.ping : this.grant,
                method,
                method === 'Play' ? { revision: this.score.revision } : x,
                c,
              ),
            ),
          )
        },
      },
    })
    this.uiGrant = this.k.grant(this.owner, 'Shell', 'UI', ['Event'])
    this.ui = await this.rpc('ui', {
      text: this.programs.ui,
      apply: true,
      tone: this.project?.tone,
    })
    if (this.project)
      await this.k.send(this.grant, 'SetTone', this.project.tone)
    this.update()
  }
  async emit(name: string, value = 0) {
    try {
      this.error = ''
      await this.k.send(this.uiGrant, 'Event', { name, value })
    } catch (e) {
      this.error = String(e).replace(/^(Error: )+/, '')
    } finally {
      this.update()
    }
  }
  close() {
    if (this.closed) return
    this.update = () => {}
    this.lifetime.abort()
    clearInterval(this.poll)
    clearInterval(this.timer)
    this.closed = true
    this.k.destroy(this.owner)
    this.voice?.stop()
    for (const w of this.workers.values()) w.terminate()
    this.workers.clear()
  }
}
