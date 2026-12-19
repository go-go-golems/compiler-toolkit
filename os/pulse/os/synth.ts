import { Kernel, fields, empty, requireThat as check } from './kernel'
import { between } from './language'
export function synth(
  k: Kernel,
  owner,
  read: Function,
  generate: Function,
  notify: Function,
) {
  const audio = k.grant(owner, 'Synth', 'Audio', [
    'Prepare',
    'Activate',
    'Tone',
    'Stop',
    'Cancel',
  ])
  let desired = 0,
    active = 0,
    tone = 0.18
  k.endpoint('Synth', {
    Play: {
      check: (p) => fields(p, ['revision']) && p.revision === read().revision,
      run: async (p, c) => {
        const rev = ++desired
        const source = read()
        notify('Preparing', p.revision)
        const current = () =>
          check(rev === desired && !c.signal.aborted, 'Superseded score')
        try {
          const { plan, wire } = await generate(source.text, c.signal)
          current()
          const token = await k.send(
            audio,
            'Prepare',
            { revision: p.revision, plan, wire: source.override ?? wire, tone },
            c,
          )
          current()
          active = await k.send(audio, 'Activate', token, c)
          current()
          notify('Playing', p.revision)
          return active
        } catch (e) {
          if (desired === rev) notify(String(e), p.revision)
          throw e
        }
      },
    },
    Stop: {
      check: empty,
      run: async (_, c) => {
        const rev = ++desired
        active = 0
        await k.send(audio, 'Stop', null, c)
        if (rev === desired) notify('Stopped')
      },
    },
    SetTone: {
      check: (x) => !!between(x, 0.01, 1),
      run: async (x, c) => {
        tone = x
        if (active) await k.send(audio, 'Tone', { token: active, value: x }, c)
      },
    },
  })
  return k.grant(owner, 'UI', 'Synth', ['Play', 'Stop', 'SetTone'])
}
