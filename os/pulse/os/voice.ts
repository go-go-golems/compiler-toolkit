import { Player } from '../audio'
import { Kernel, fields, empty, requireThat as check, policy } from './kernel'
import { between, integer } from './language'
export function planOK(plan) {
  if (
    !fields(plan, ['events', 'bpm', 'division']) ||
    plan.division !== '1/8' ||
    !Array.isArray(plan.events)
  )
    return false
  integer(plan.events.length, 1, policy.steps)
  between(plan.bpm, 40, 240)
  check(
    (plan.events.length * 30) / plan.bpm <= policy.seconds,
    'Phrase too long',
  )
  return plan.events.every(
    (e) =>
      e === null ||
      (fields(e, ['hz', 'level', 'decay', 'wave']) &&
        between(e.hz, 30, 2200) &&
        between(e.level, 0, 1) >= 0 &&
        between(e.decay, 0.25, 8) &&
        ['saw', 'triangle', 'sine', 'square'].includes(e.wave)),
  )
}
export const prepared = (x: any) =>
  fields(x, ['wire', 'plan', 'tone', 'revision']) &&
  typeof x.wire === 'string' &&
  x.wire.length <= policy.wire &&
  Number.isSafeInteger(x.revision) &&
  !!between(x.tone, 0.01, 1) &&
  planOK(x.plan)
export class Voice {
  serial = 0
  live?: any
  staged?: any
  pending?: Player
  stats: any
  volume = 0.12
  dry = false
  constructor(
    k: Kernel,
    public compile: Function,
    public url: string,
    public changed: Function,
    public create = (options: any) => new Player(options),
  ) {
    k.endpoint('Audio', {
      Prepare: {
        check: prepared,
        run: async (p, c) => {
          this.cancel()
          const token = this.serial
          const artifact = await compile(p.wire, c.signal)
          check(
            token === this.serial && !c.signal.aborted,
            'Superseded preparation',
          )
          const candidate = { ...p, artifact, token }
          this.staged = candidate
          const expires = setTimeout(() => {
            if (this.staged === candidate) this.cancel()
          }, policy.timeout)
          this.staged.expires = expires
          return token
        },
      },
      Activate: {
        check: Number.isSafeInteger,
        run: async (token, c) => {
          const a = this.staged
          check(a && a.token === token && !this.pending, 'Stale candidate')
          const p = this.create({
            id: token,
            controls: a.artifact.report.controls,
            initial: [],
            sequence: a.plan,
            values: { tone: a.tone },
            stats: (data) => {
              if (this.live?.player === p) this.stats = data
            },
          })
          this.pending = p
          const stop = () => {
            if (this.pending === p) this.cancel()
          }
          c.signal.addEventListener('abort', stop, { once: true })
          try {
            await p.start(
              url,
              a.artifact.module,
              null,
              a.plan.bpm,
              0,
              this.dry,
              (message) => {
                if (this.live?.player === p) {
                  this.stop()
                  changed(message)
                } else stop()
              },
            )
            check(
              this.pending === p &&
                this.staged === a &&
                !p.stopped &&
                !c.signal.aborted,
              'Cancelled activation',
            )
            this.live?.player.stop()
            clearTimeout(a.expires)
            this.pending = undefined
            this.staged = undefined
            this.stats = null
            this.live = { ...a, player: p }
            p.master.gain.value = this.volume
            changed()
            return token
          } finally {
            stop()
            c.signal.removeEventListener('abort', stop)
          }
        },
      },
      Tone: {
        check: (x) =>
          fields(x, ['token', 'value']) &&
          Number.isSafeInteger(x.token) &&
          !!between(x.value, 0.01, 1),
        run: (x) => {
          check(
            this.live?.token === x.token &&
              this.live.artifact.report.controls.length,
            'Tone unavailable on this voice',
          )
          this.live.player.update('tone', x.value)
          this.live.tone = x.value
        },
      },
      Stop: { check: empty, run: () => this.stop() },
      Cancel: { check: empty, run: () => this.cancel() },
    })
  }
  cancel() {
    this.serial++
    clearTimeout(this.staged?.expires)
    this.staged = undefined
    this.pending?.stop()
    this.pending = undefined
  }
  stop() {
    this.cancel()
    this.live?.player.stop()
    this.live = undefined
    this.stats = null
    this.changed()
  }
}
