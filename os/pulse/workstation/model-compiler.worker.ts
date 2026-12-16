import { mountModel } from './presentation'
import { analyze } from './analysis'
import { policy, requireThat as check } from '../os/kernel'

let session,
  frame,
  serial = 0,
  inTurn = false
const replies = new Map<number, any>()
let effects: any[] = []
function flush() {
  const result = { frame, effects }
  frame = undefined
  effects = []
  return result
}
// Timer turns have no inbound port. Publish after all their effects have been staged.
function publish(value) {
  frame = value
  if (!inTurn)
    queueMicrotask(() => {
      if (frame) self.postMessage(flush())
    })
}
self.onmessage = async ({ data, ports: [port] }: MessageEvent) => {
  inTurn = true
  try {
    let analysis
    if (data.op === 'mount') {
      const { bundle, model } = data.spec
      analysis = analyze(bundle, model)
      const api = {
        owner: { live: true },
        cleanup: new Set(),
        canSubmit: (n) => n + replies.size <= policy.pending,
        grant(alias, method) {
          check(
            bundle.manifest.requires.some(
              (r) => r.name === alias && r.rights.includes(method),
            ),
            'Undeclared effect',
          )
        },
        bind(binding) {
          effects.push({ binding })
        },
        send(alias, method, args, parent) {
          return new Promise((resolve, reject) => {
            const id = ++serial
            replies.set(id, { resolve, reject })
            effects.push({ id, alias, method, args, handler: parent.handler })
          })
        },
      }
      session = mountModel(data.spec, api, publish)
    } else if (data.op === 'event') session.event(data.input, {})
    else if (data.op === 'signal') session.signal(data.handler, data.value)
    else if (data.op === 'reply') {
      const pending = replies.get(data.id)
      replies.delete(data.id)
      if (data.error) pending.reject(Error(data.error))
      else pending.resolve(data.value)
      // The interpreter's promise continuation executes before the batch is returned.
      await Promise.resolve()
    }
    port.postMessage({ value: { ...flush(), analysis } })
  } catch (e) {
    port.postMessage({ error: String(e) })
  } finally {
    inTurn = false
    port.close()
  }
}
