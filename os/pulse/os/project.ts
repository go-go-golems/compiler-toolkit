import { fields, policy, requireThat as check } from './kernel'
import { between } from './language'
export const programNames = ['ui', 'score', 'pulse', 'frame', 'aggregate']
export const connections = [
  'UI → Synth',
  'UI → Counter',
  'Synth → Audio',
  'Audio → Graphics',
  'Inspector → Telemetry',
]
export const projectBytes = 2 * 1024 * 1024
export type Project = {
  version: 'patchos/1'
  programs: Record<string, string>
  connections: string[]
  tone: number
}
export function parseProject(text: string): Project {
  check(
    new TextEncoder().encode(text).length <= projectBytes,
    'Project exceeds 2 MiB',
  )
  const data = JSON.parse(text)
  check(
    fields(data, ['version', 'programs', 'connections', 'tone']) &&
      data.version === 'patchos/1',
    'Expected patchos/1 project',
  )
  check(
    JSON.stringify(data.connections) === JSON.stringify(connections),
    'Unsupported connections',
  )
  check(fields(data.programs, programNames), 'Expected five programs')
  between(data.tone, 0.01, 1)
  for (const t of Object.values(data.programs))
    check(
      typeof t === 'string' &&
        new TextEncoder().encode(t).length <= policy.wire,
      'Invalid program length',
    )
  return data
}
export function save(r) {
  const body = JSON.stringify(
    {
      version: 'patchos/1',
      connections,
      programs: r.programs,
      tone: r.ui.state.tone,
    },
    null,
    2,
  )
  parseProject(body)
  const url = URL.createObjectURL(
    new Blob([body], { type: 'application/json' }),
  )
  const a = document.createElement('a')
  a.download = 'patchos.json'
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
