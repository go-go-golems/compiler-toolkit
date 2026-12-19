import { source } from '../os/host'
import { policy } from '../os/kernel'

// Only this fixed script runs in the opaque frame. It creates the worker in
// its own origin, then forwards one private port, including RPC reply ports.
const bootstrap = `
addEventListener("message", e => {
  const port = e.ports[0]
  try {
    const url = URL.createObjectURL(new Blob([e.data], { type: "text/javascript" }))
    const worker = new Worker(url)
    URL.revokeObjectURL(url)
    worker.onerror = ev => port.postMessage({ error: ev.message || 'Worker failed', lineno: ev.lineno })
    worker.onmessage = ev => port.postMessage({ value: ev.data })
    port.onmessage = ev => worker.postMessage(ev.data, ev.ports)
    port.postMessage({ ready: true })
  } catch (error) { port.postMessage({ error: String(error) }) }
}, { once: true })`
const frameSource = (name: string) =>
  'data:text/html,' +
  encodeURIComponent(
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src data:${name === 'policy' ? " 'wasm-unsafe-eval'" : ''}; worker-src blob:; connect-src 'none'"><script src="data:text/javascript,${encodeURIComponent(bootstrap)}"></script>`,
  )

class Channel extends EventTarget {
  onmessage?: (event: MessageEvent) => void
  onerror?: (event: ErrorEvent) => void
  constructor(
    private port: MessagePort,
    private frame: HTMLIFrameElement,
  ) {
    super()
  }
  postMessage(message: unknown, transfer: Transferable[] = []) {
    this.port.postMessage(message, transfer)
  }
  terminate() {
    this.port.close()
    // Removing the owning document also terminates its dedicated worker.
    this.frame.remove()
  }
}

export async function isolatedWorker(
  name: string,
  suffix: string,
  signal?: AbortSignal,
) {
  const script = (await source(name)) + suffix
  signal?.throwIfAborted()
  return new Promise<Channel>((resolve, reject) => {
    const frame = document.createElement('iframe')
    const { port1, port2 } = new MessageChannel()
    const channel = new Channel(port1, frame)
    const abort = () => {
      cleanup()
      channel.terminate()
      reject(Error('Cannot start isolated worker'))
    }
    const timer = setTimeout(abort, policy.timeout)
    function cleanup() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
    signal?.addEventListener('abort', abort, { once: true })
    port1.onmessage = ({ data }) => {
      if (data.error) return abort()
      cleanup()
      port1.onmessage = ({ data }) => {
        if (data.error) {
          const error = new ErrorEvent('error', {
            message: data.error,
            lineno: data.lineno,
          })
          channel.dispatchEvent(error)
          channel.onerror?.(error)
        } else
          channel.onmessage?.(new MessageEvent('message', { data: data.value }))
      }
      resolve(channel)
    }
    frame.hidden = true
    frame.sandbox.add('allow-scripts')
    frame.onload = () => frame.contentWindow?.postMessage(script, '*', [port2])
    frame.src = frameSource(name)
    document.body.append(frame)
  })
}
