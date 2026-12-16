import { listen, newTurn } from './runtime'
import { call, spawn } from '../os/host'
import { requireThat as check } from '../os/kernel'

export async function startProcess(spec, api, publish, signal) {
  const worker = await spawn('model')
  const controller = new AbortController()
  const live = () => !controller.signal.aborted && api.owner.live
  const subscriptions = new Map<string, Function>()
  function bind({ key, handler, stream }) {
    subscriptions.get(key)?.()
    if (!stream) return
    let busy = false,
      latest: any,
      dirty = false
    async function deliver(value) {
      latest = value
      dirty = true
      if (busy) return
      busy = true
      try {
        while (live() && dirty && subscriptions.get(key) === stop) {
          dirty = false
          await run({ op: 'signal', handler, value: latest })
        }
      } catch (e) {
        fault(e)
      } finally {
        busy = false
      }
    }
    const stop = listen(api.owner.id, stream, deliver, () =>
      subscriptions.delete(key),
    )
    subscriptions.set(key, stop)
  }
  const close = () => {
    subscriptions.forEach((stop) => stop())
    controller.abort()
    worker.terminate()
    api.cleanup.delete(close)
  }
  api.cleanup.add(close)
  let revision = 0
  function receive({ frame, effects }, parent?) {
    if (!live()) return
    if (frame && frame.revision > revision) {
      revision = frame.revision
      publish(frame)
    }
    if (effects.length && !parent)
      parent = newTurn(api.owner, controller.signal)
    if (effects.length && parent.root.left < effects.length)
      throw Error('Causal budget')
    for (const { id, alias, method, args, handler, binding } of effects) {
      if (binding) {
        bind(binding)
        continue
      }
      // The Action runs in the package even when ui.event initiated this turn.
      const context = { ...parent, handler, endpoint: spec.bundle.manifest.id }
      const reply = (result) =>
        live() && run({ op: 'reply', id, ...result }, context).catch(fault)
      try {
        api.send(alias, method, args, context).then(
          (value) => reply({ value }),
          (e) => reply({ error: String(e) }),
        )
      } catch (e) {
        reply({ error: String(e) })
      }
    }
  }
  async function run(message, parent?) {
    check(live(), 'Process closed')
    let batch
    try {
      batch = await call(worker, message, controller.signal)
    } catch (e) {
      if (message.op === 'event' && String(e).includes('timed out')) fault(e)
      throw e
    }
    parent?.signal.throwIfAborted()
    receive(batch, parent)
    return batch
  }
  function fault(e) {
    if (live()) {
      close()
      api.fault(String(e))
    }
  }
  worker.addEventListener('error', (e) => fault(e.message))
  worker.onmessage = ({ data }) => {
    try {
      receive(data)
    } catch (e) {
      fault(e)
    }
  }
  try {
    signal.throwIfAborted()
    const { analysis } = await run({ op: 'mount', spec })
    signal.throwIfAborted()
    return {
      analysis,
      close,
      async event(input, parent) {
        const { frame } = await run({ op: 'event', input }, parent)
        return frame.revision
      },
    }
  } catch (e) {
    close()
    throw e
  }
}
