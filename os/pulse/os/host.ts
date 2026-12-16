import { unpackText } from '@go-go-golems/ctk-workbench'
import { blobText } from '@go-go-golems/ctk-workbench/page'
import { policy } from './kernel'
export const source = (name: string) => unpackText(blobText(name)!)
export async function spawn(name: string, suffix = '') {
  const url = URL.createObjectURL(
    new Blob([await source(name), suffix], { type: 'text/javascript' }),
  )
  const worker = new Worker(url)
  worker.onerror = (e) => console.error(name, e.message, e.lineno, e.colno)
  URL.revokeObjectURL(url)
  return worker
}
export function call(
  worker: EventTarget & {
    postMessage(message: unknown, transfer: Transferable[]): void
  },
  input: any,
  signal?: AbortSignal,
  timeoutMs = policy.timeout,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel()
    const close = () => {
      worker.removeEventListener('error', onError)
      port1.close()
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
    }
    const onError = (event: Event) => {
      close()
      const { message, lineno } = event as ErrorEvent
      reject(Error(lineno ? message + ' at line ' + lineno : message))
    }
    worker.addEventListener('error', onError)
    const cancel = () => {
      close()
      reject(Error('Cancelled or timed out'))
    }
    const timer = setTimeout(cancel, timeoutMs)
    if (signal?.aborted) return cancel()
    signal?.addEventListener('abort', cancel, { once: true })
    port1.onmessageerror = () => {
      close()
      reject(Error('Service reply could not be cloned'))
    }
    port1.onmessage = ({ data }) => {
      close()
      data.error ? reject(Error(data.error)) : resolve(data.value)
    }
    worker.postMessage(input, [port2])
  })
}
