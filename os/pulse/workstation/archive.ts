import { snapshot, restore, quota, installed, records } from './files'
import { validProject } from './projects'
import { verify, service, expose } from './runtime'
import { requireThat as check } from '../os/kernel'
import { clearCache } from './wasm'
const format = 'patchos.workspace/1'
async function hash(blob: Blob) {
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
}
// Length-prefixed UTF-8 manifest, then each distinct blob in insertion order.
// Limit metadata separately so a tiny file table cannot reserve the entire workspace.
const manifestLimit = quota / 16
export async function archive(theme) {
  const blobs = new Map<string, Blob>(),
    nodes: any[] = [],
    packages = installed()
  for (const { blob, ...n } of snapshot()) {
    const digest = await hash(blob)
    blobs.set(digest, blob)
    nodes.push({ ...n, digest })
  }
  const table = Array.from(blobs, ([digest, b]) => ({ digest, size: b.size }))
  const manifest = new Blob([
    JSON.stringify({ format, nodes, table, packages, theme, saved: records() }),
  ])
  check(manifest.size <= manifestLimit, 'Workspace metadata too large')
  const prefix = new DataView(new ArrayBuffer(4))
  prefix.setUint32(0, manifest.size)
  return new Blob([prefix, manifest, ...blobs.values()])
}
export async function unpack(input: Blob) {
  check(input.size <= quota + manifestLimit + 4, 'Workspace too large')
  const len = new DataView(await input.slice(0, 4).arrayBuffer()).getUint32(0)
  check(len <= manifestLimit, 'Manifest too large')
  let offset = 4 + len
  const m = JSON.parse(await input.slice(4, offset).text())
  check(
    m.format === format &&
      ['light', 'dark'].includes(m.theme) &&
      Array.isArray(m.packages) &&
      Array.isArray(m.table) &&
      Array.isArray(m.nodes),
    'Invalid workspace',
  )
  const ids = new Set()
  for (const b of m.packages) {
    verify(b)
    check(!ids.has(b.manifest.id), 'Duplicate application')
    ids.add(b.manifest.id)
  }
  const blobs = new Map()
  for (const { size, digest } of m.table) {
    check(
      Number.isSafeInteger(size) &&
        size >= 0 &&
        size <= quota &&
        offset + size <= input.size &&
        !blobs.has(digest),
      'Invalid blob table',
    )
    const blob = input.slice(offset, offset + size)
    check((await hash(blob)) === digest, 'Content hash mismatch')
    blobs.set(digest, blob)
    offset += size
  }
  check(offset === input.size, 'Unexpected workspace bytes')
  const entries = m.nodes.map(({ digest, ...n }) => {
    const blob = blobs.get(digest)
    check(
      blob && typeof n.mime === 'string' && Number.isFinite(n.modifiedMs),
      'Missing content',
    )
    return { ...n, blob: blob.slice(0, blob.size, n.mime) }
  })
  for (const id of ['Documents', 'Music', 'Pictures', 'Projects'])
    check(
      entries.some((n) => n.id === id && n.kind === 'directory'),
      'Missing workspace folder',
    )
  check(
    Array.isArray(m.saved) &&
      new Set(m.saved.map((r) => r.key)).size === m.saved.length,
    'Duplicate journal records',
  )
  for (const r of m.saved) {
    check(
      (typeof r.key === 'string' &&
        r.key.startsWith('project/') &&
        validProject(r.project)) ||
        (r.key === 'bookmarks' &&
          Array.isArray(r.items) &&
          r.items.every(
            (x) =>
              typeof x.path === 'string' &&
              (!x.base || typeof x.base === 'string'),
          )) ||
        (typeof r.key === 'string' &&
          r.key.startsWith('draft/') &&
          typeof r.text === 'string' &&
          typeof r.name === 'string' &&
          ['md', 'code'].includes(r.mode)),
      'Invalid journal entry',
    )
  }
  await restore(entries, m.packages, m.saved)
  return m
}

export function registerWorkspace({ theme, toggle, canClose, restart }) {
  service('workspace', {
    clearCache,
    export: () => archive(theme()),
    async restore({ file }) {
      if (
        !confirm(
          'Replace the workspace and close all windows? Export first to keep your current files.',
        ) ||
        !canClose()
      )
        throw Error('Restore cancelled')
      const { theme } = await unpack(file)
      // Reply before the desktop retires the requesting owner.
      setTimeout(() => restart(theme), 0)
      return { theme }
    },
    theme: () => {
      toggle()
      return { theme: theme() }
    },
  })
  expose('workspace', 'export', 'restore', 'theme', 'clearCache')
}
