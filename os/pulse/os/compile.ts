import { installCTK } from '../pulse/src/ctk.mjs'
import { inspect, measure } from '../inspection'
export function compilePulse({ wire, trial }) {
  const t = performance.now()
  const a = installCTK(wire)
  const tone = a.verified.regions.some((r) => r.name === 'tone')
  const report = inspect(
    a,
    tone
      ? [{ name: 'tone', slot: 'tone', min: 0.01, max: 1, value: 0.18 }]
      : [],
  )
  report.compileMs = performance.now() - t
  return {
    bytes: a.bytes,
    report,
    metrics: trial ? measure(a, report, trial) : null,
  }
}
