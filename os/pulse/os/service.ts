export function serve(handle: (msg: any) => any) {
  self.onmessage = ({ data, ports }) => {
    const port = ports[0]
    try {
      port.postMessage({ value: handle(data) })
    } catch (e) {
      port.postMessage({ error: String(e).slice(0, 240) })
    } finally {
      port.close()
    }
  }
}
