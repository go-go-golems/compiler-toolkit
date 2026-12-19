import type { Artifact } from '../ctk-js-wasm/artifact'

// Derived images never enter the workspace DB or a portable archive.
async function transaction<T>(
  mode: IDBTransactionMode,
  request: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('patchos.images', 1)
    let blocked = false
    r.onupgradeneeded = () => r.result.createObjectStore('images')
    r.onblocked = () => {
      blocked = true
      reject(Error('Image store blocked'))
    }
    r.onerror = () => reject(r.error)
    r.onsuccess = () => (blocked ? r.result.close() : resolve(r.result))
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('images', mode)
      const r = request(tx.objectStore('images'))
      tx.oncomplete = () => resolve(r.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
export const readImage = (slot: string): Promise<Artifact | undefined> =>
  transaction('readonly', (s) => s.get(slot))
export const saveImage = (slot: string, record: Artifact) =>
  transaction('readwrite', (s) => s.put(record, slot))
export async function pruneImages(slots: Set<string>) {
  await transaction('readwrite', (store) => {
    const keys = store.getAllKeys()
    keys.onsuccess = () => {
      for (const k of keys.result) if (!slots.has(String(k))) store.delete(k)
    }
    return keys
  })
}
export const clearImages = () => transaction('readwrite', (s) => s.clear())
