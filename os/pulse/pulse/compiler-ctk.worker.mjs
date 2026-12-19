import { installCTK } from './src/ctk.mjs'
import { inspect, measure } from '../inspection.ts'
let current
self.onmessage = ({ data, ports }) => {
  const { id, wire, type } = data
  try {
    if (type === 'measure' && current?.id === id) {
      self.postMessage({
        type: 'measured',
        id,
        result: {
          ...measure(current.artifact, current.report, data),
          source: data.source,
        },
      })
    }
    if (!['install', 'preview'].includes(type) || typeof wire !== 'string')
      return
    const start = performance.now()
    const artifact = installCTK(wire)
    const report = inspect(artifact, data.controls ?? [], data)
    report.compileMs = performance.now() - start
    if (type === 'preview') {
      if (data.trial) {
        const metrics = data.trial.samples
          ? measure(artifact, report, data.trial)
          : undefined
        ports[0].postMessage({ report, metrics })
        return
      }
      ports[0].postMessage(
        'Verified · ' +
          report.work +
          ' work · ' +
          report.stateBytes +
          ' B state · ' +
          report.wasmBytes +
          ' B Wasm',
      )
      return
    }
    current = { id, artifact, report }
    self.postMessage({
      type: 'installed',
      id,
      module: artifact.module,
      report,
      bytes: artifact.bytes,
    })
  } catch (e) {
    if (type === 'preview') return ports[0].postMessage(String(e))
    self.postMessage({
      type: type === 'measure' ? 'measurementError' : 'rejected',
      id,
      error: String(e),
    })
  }
}
