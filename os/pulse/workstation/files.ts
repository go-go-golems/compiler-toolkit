import { stream, service, expose, dispose, evaluate } from './runtime'
import { requireThat as check, policy } from '../os/kernel'
export const home = 'root'
type Entry = {
  id: string
  parent: string
  name: string
  kind: string
  mime: string
  contentRev: number
  metaRev: number
  modifiedMs: number
  deleted: boolean
  blob: Blob
}
let updates: BroadcastChannel | undefined
let db: IDBDatabase | undefined,
  nodes = new Map<string, Entry>()
const listeners = new Set<() => void>()
export function watch(cb) {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}
export function changed() {
  for (const fn of listeners) fn()
}
export const mode = () =>
  db
    ? 'IndexedDB · ' + (location.protocol === 'file:' ? 'file' : 'origin')
    : 'Memory · export before closing'
export const quota = 256 * 1024 ** 2
const extension = (name) =>
  ({
    md: 'text/markdown',
    json: 'application/json',
    png: 'image/png',
    wav: 'audio/wav',
    js: 'text/javascript',
    txt: 'text/plain',
  })[name.split('.').pop().toLowerCase()] || 'application/octet-stream'
function entry(id, parent, name, folder = false, blob = new Blob()) {
  return {
    id,
    parent,
    name,
    kind: folder ? 'directory' : 'file',
    mime: folder ? '' : blob.type || extension(name),
    contentRev: 1,
    metaRev: 1,
    modifiedMs: Date.now(),
    deleted: false,
    blob,
  }
}
const seed = () => [
  entry(home, '', 'Home', true),
  ...['Documents', 'Pictures', 'Music', 'Projects'].map((n) =>
    entry(n, home, n, true),
  ),
  entry(
    'intro',
    'Documents',
    'Welcome.md',
    false,
    new Blob([
      '# Welcome to PatchOS\n\nThis document lives in **Documents**. Change it and press Save.\n\n- Draw in Paint and save to Pictures.\n- Insert an image using the image menu.\n- Open [the handbook](patch://help/start).\n',
    ]),
  ),
]
function loadDB() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('patchos.workstation', 3)
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains('nodes'))
        r.result.createObjectStore('nodes', { keyPath: 'id' })
      r.result.createObjectStore('journal', { keyPath: 'key' })
      if (!r.result.objectStoreNames.contains('packages'))
        r.result.createObjectStore('packages', { keyPath: 'manifest.id' })
    }
    r.onsuccess = () => {
      r.result.onversionchange = () => r.result.close()
      resolve(r.result)
    }
    r.onerror = () => reject(r.error)
  })
}
const journal = new Map<string, any>()
export const records = () => Array.from(journal.values())
export function record(key, value?) {
  if (value) journal.set(key, { key, ...value })
  else journal.delete(key)
  if (!db) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const tx = db!.transaction('journal', 'readwrite')
    const store = tx.objectStore('journal')
    if (value) store.put(journal.get(key))
    else store.delete(key)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}
let apps: any[] = []
export const durable = () => !!db
export const installed = () => apps.slice()
export async function persist(b) {
  if (db)
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction('packages', 'readwrite')
      tx.objectStore('packages').put(b)
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  apps = [...apps.filter((x) => x.manifest.id !== b.manifest.id), b]
}
export async function mount() {
  try {
    db = await loadDB()
    await new Promise<void>((resolve, reject) => {
      const req = db!.transaction('journal').objectStore('journal').getAll()
      req.onsuccess = () => {
        for (const r of req.result) journal.set(r.key, r)
        resolve()
      }
      req.onerror = () => reject(req.error)
    })
    apps = await new Promise((resolve, reject) => {
      const req = db!.transaction('packages').objectStore('packages').getAll()
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } catch {
    db = undefined
  }
  await edit((tree) => {
    if (!tree.size) for (const n of seed()) tree.set(n.id, n)
  })
  if (db && typeof BroadcastChannel !== 'undefined') {
    updates = new BroadcastChannel('patchos.nodes')
    updates.onmessage = () => {
      const req = db!.transaction('nodes').objectStore('nodes').getAll()
      req.onsuccess = () => {
        nodes = new Map(req.result.map((n) => [n.id, n]))
        changed()
      }
    }
  }
}
function validate(tree: Map<string, Entry>) {
  const names = new Set<string>()
  let bytes = 0
  check(tree.get(home)?.kind === 'directory', 'Missing workspace root')
  for (const n of tree.values()) {
    check(
      typeof n.id === 'string' &&
        n.id.length > 0 &&
        n.id.length <= 64 &&
        typeof n.name === 'string' &&
        /^[^/\\\u0000-\u001f]{1,255}$/.test(n.name) &&
        !['.', '..'].includes(n.name),
      'Invalid file name',
    )
    check(
      n.blob instanceof Blob &&
        ['file', 'directory'].includes(n.kind) &&
        typeof n.mime === 'string' &&
        typeof n.deleted === 'boolean' &&
        Number.isSafeInteger(n.contentRev) &&
        Number.isSafeInteger(n.metaRev),
      'Malformed entry',
    )
    const key = JSON.stringify([n.parent, n.name])
    if (!n.deleted) {
      check(!names.has(key), 'Name already exists')
      names.add(key)
    }
    bytes += n.blob.size
    check(bytes <= quota, 'Workspace quota')
    const seen = new Set()
    let cur = n
    while (cur.id !== home) {
      check(!seen.has(cur.id), 'Directory cycle')
      seen.add(cur.id)
      cur = tree.get(cur.parent)!
      check(cur?.kind === 'directory', 'Missing directory')
    }
    check(!cur.parent && !cur.deleted, 'Invalid root')
  }
}
// Read and compare against the latest committed records in the same transaction.
// Blob references are immutable. Only changed records are written.
function edit<T>(
  fn: (tree: Map<string, Entry>) => T,
  signal?: AbortSignal,
  packages?: any[],
  saved: any[] = [],
): Promise<T> {
  const stage = (old: Map<string, Entry>) => {
    signal?.throwIfAborted()
    const tree = new Map(old)
    const result = fn(tree)
    validate(tree)
    return { tree, result }
  }
  if (!db) {
    const r = stage(nodes)
    if (packages) {
      apps = packages
      journal.clear()
      for (const r of saved) journal.set(r.key, r)
    }
    nodes = r.tree
    changed()
    return Promise.resolve(r.result)
  }
  return new Promise((resolve, reject) => {
    const tx = db!.transaction(
        packages ? ['nodes', 'packages', 'journal'] : ['nodes'],
        'readwrite',
      ),
      store = tx.objectStore('nodes'),
      req = store.getAll()
    let after: ReturnType<typeof stage>, failure
    const abort = () => {
      try {
        tx.abort()
      } catch {}
    }
    signal?.addEventListener('abort', abort, { once: true })
    tx.onabort = () => {
      signal?.removeEventListener('abort', abort)
      reject(failure ?? tx.error ?? Error('Cancelled write'))
    }
    tx.oncomplete = () => {
      signal?.removeEventListener('abort', abort)
      if (packages) {
        apps = packages
        journal.clear()
        for (const r of saved) journal.set(r.key, r)
      }
      nodes = after.tree
      if (after.result !== undefined || packages) updates?.postMessage(null)
      changed()
      resolve(after.result)
    }
    req.onsuccess = () => {
      try {
        const before = new Map<string, Entry>(req.result.map((n) => [n.id, n]))
        after = stage(before)
        if (packages) {
          const target = tx.objectStore('packages')
          const log = tx.objectStore('journal')
          log.clear()
          for (const r of saved) log.put(r)
          target.clear()
          for (const b of packages) target.put(b)
        }
        for (const [key, n] of after.tree)
          if (before.get(key) !== n) store.put(n)
        for (const k of before.keys()) if (!after.tree.has(k)) store.delete(k)
      } catch (e) {
        failure = e
        abort()
      }
    }
  })
}
export const snapshot = () => Array.from(nodes.values())
export const restore = (entries: Entry[], packages, saved) =>
  edit(
    (tree) => {
      tree.clear()
      for (const n of entries) {
        check(!tree.has(n.id), 'Duplicate id')
        tree.set(n.id, n)
      }
    },
    undefined,
    packages,
    saved,
  )
const meta = ({ blob, ...n }: Entry) => ({ ...n, size: blob.size })
export function resolvePath(
  base: string,
  path: string,
  root = home,
  tree = nodes,
) {
  let id = path.startsWith('/') ? root : base
  for (const name of path.split('/')) {
    if (!name || name === '.') continue
    if (name === '..') {
      check(id !== root, 'Outside grant')
      id = tree.get(id)!.parent
    } else {
      const n = [...tree.values()].find(
        (n) => n.parent === id && !n.deleted && n.name === name,
      )
      check(n, 'Not found: ' + name)
      id = n.id
    }
  }
  return id
}
const scopes = new Map<number, string>()
export function scope(owner, id) {
  check(nodes.get(id)?.kind === 'directory', 'Select a directory')
  scopes.set(owner, id)
  dispose.get(owner)?.add(() => scopes.delete(owner))
}
function lookup(tree: Map<string, Entry>, id: string, c, trash = false) {
  const root = scopes.get(c.owner.id) ?? home
  const n = tree.get(id)
  check(n, 'Missing entry')
  for (let cur = n; ; cur = tree.get(cur.parent)!) {
    check(cur && (trash || !cur.deleted), 'Unavailable entry')
    if (cur.id === root) break
    check(cur.id !== home, 'Outside grant')
  }
  return n
}
function list(x, c) {
  const root = scopes.get(c.owner.id) ?? home
  const id = x.parent ?? root
  lookup(nodes, id, c)
  let rows = [...nodes.values()]
    .filter((n) => {
      if (n.id === root) return false
      try {
        lookup(nodes, n.id, c, x.trash)
        return x.trash ? n.deleted : !n.deleted && (x.all || n.parent === id)
      } catch {
        return false
      }
    })
    .map(meta)
  if (x.search)
    rows = rows.filter((n) =>
      n.name.toLowerCase().includes(x.search.toLowerCase()),
    )
  if (x.program) {
    const q = x.program.wire
    const params = {
      ...Object.fromEntries(
        (x.program.params ?? []).map((p) => [p.key, p.value]),
      ),
      ...x.params,
    }
    const fuel = { left: policy.work }
    const evalRow = (node, row) => evaluate(node, { item0: row, params, fuel })
    rows = rows.filter((r) => (q.filters ?? []).every((e) => evalRow(e, r)))
    rows.sort((a, b) => {
      for (const [node, dir] of q.order ?? []) {
        const av = evalRow(node, a),
          bv = evalRow(node, b)
        if (av !== bv) return (av < bv ? -1 : 1) * (dir === 'desc' ? -1 : 1)
      }
      return (
        (!q.order?.length ? a.name.localeCompare(b.name) : 0) ||
        a.id.localeCompare(b.id)
      )
    })
  }
  const offset = Number(x.cursor ?? 0),
    end = offset + (x.limit ?? rows.length)
  return {
    rows: rows.slice(offset, end),
    cursor: end < rows.length ? String(end) : null,
  }
}
function create(x, c, folder = false) {
  return edit((tree) => {
    const parent = x.parent ?? scopes.get(c.owner.id) ?? home
    lookup(tree, parent, c)
    const node = entry(
      crypto.randomUUID(),
      parent,
      x.name,
      folder,
      x.blob ?? new Blob([x.text ?? ''], { type: x.mime ?? '' }),
    )
    tree.set(node.id, node)
    return meta(node)
  }, c.signal)
}
function change(action, x, c) {
  return edit((tree) => {
    const n = lookup(tree, x.id, c, action === 'restore')
    check(n.id !== (scopes.get(c.owner.id) ?? home), 'Root protected')
    const updated = { ...n, modifiedMs: Date.now() }
    if (action === 'write') {
      check(
        n.kind === 'file' && n.contentRev === x.expectedRev,
        'Conflict · save a copy or reload',
      )
      updated.contentRev++
      updated.blob = x.blob ?? new Blob([x.text], { type: n.mime })
    } else {
      check(n.metaRev === x.expectedMetaRev, 'Metadata conflict')
      updated.metaRev++
      if (['Documents', 'Pictures', 'Music', 'Projects'].includes(n.id))
        throw Error('Protected workspace folder')
      if (action === 'trash' || action === 'restore')
        updated.deleted = action === 'trash'
      if (action === 'rename') updated.name = x.name
      if (action === 'move') {
        lookup(tree, x.to, c)
        updated.parent = x.to
      }
    }
    tree.set(n.id, updated)
    return meta(updated)
  }, c.signal)
}
const fs = {
  watch: stream('files', 'watch', (owner, notify) => {
    // Do not disclose changes outside the selected directory.
    const snapshot = () =>
      JSON.stringify(
        [...nodes.keys()].flatMap((id) => {
          try {
            return [meta(lookup(nodes, id, { owner }))]
          } catch {
            return []
          }
        }),
      )
    let before = snapshot()
    return watch(() => {
      const after = snapshot()
      if (before !== after) {
        before = after
        notify(null)
      }
    })
  }),
  list,
  query: list,
  read: ({ id }, c) => lookup(nodes, id, c),
  async readText({ id }, c) {
    const n = lookup(nodes, id, c)
    check(n.blob.size <= policy.wire, 'Text exceeds wire limit')
    return { ...meta(n), text: await n.blob.text() }
  },
  resolve: ({ base, path }, c) => {
    const root = scopes.get(c.owner.id) ?? home
    base = base === 'root' ? root : base
    lookup(nodes, base, c)
    return meta(lookup(nodes, resolvePath(base, path, root), c))
  },
  mkdir: (x, c) => create(x, c, true),
  createFile: (x, c) => create(x, c),
  ...Object.fromEntries(
    ['write', 'rename', 'move', 'trash', 'restore'].map((k) => [
      k,
      (x, c) => change(k, x, c),
    ]),
  ),
}
service('files', fs)
expose('files')
export function transformText({ text, program }) {
  const { prefix = '', suffix = '', upper = false } = program.wire
  check(
    typeof text === 'string' && text.length <= policy.wire,
    'Text too large',
  )
  if (program.wire.edits) {
    const { limits = {}, edits } = program.wire
    const lines = text.split('\n')
    check(lines.length <= limits.maxLines, 'Line budget')
    let start = 0,
      count = 0
    const fuel = { left: policy.work }
    const result = lines
      .map((line) => {
        const end = start + line.length,
          env = { params: { line, start, end }, fuel }
        let value = line
        for (const e of edits)
          if (evaluate(e.cond, env)) {
            check(
              evaluate(e.start, env) === start &&
                evaluate(e.end, env) === end &&
                ++count <= limits.maxEdits,
              'Line edit bounds',
            )
            value = evaluate(e.value, env)
          }
        start = end + 1
        return value
      })
      .join('\n')
    check(
      new TextEncoder().encode(result).length <=
        Math.min(limits.maxBytes, policy.wire),
      'Transform byte budget',
    )
    return result
  }
  check(
    typeof prefix === 'string' &&
      typeof suffix === 'string' &&
      text.length + (prefix.length + suffix.length) * text.split('\n').length <=
        policy.wire,
    'Transform budget',
  )
  const result = text
    .split('\n')
    .map((s) => prefix + (upper ? s.toUpperCase() : s) + suffix)
    .join('\n')
  check(result.length <= policy.wire, 'Transform too large')
  return result
}
service('documents', { transform: transformText })
expose('documents')
