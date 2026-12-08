// idb.ts — a KV (project.ts) on IndexedDB: the user's projects, their edits to built-in ones, and files they gave the
// page (Doom's WAD). One database, one object store. Falls back to memory where IndexedDB is refused.

import { memoryKV } from '../project.ts';
import type { KV } from '../project.ts';

export async function idbKV(name = 'ctk-workbench'): Promise<KV> {
  let db: IDBDatabase;
  try {
    db = await new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  } catch (e) {
    console.warn('IndexedDB is not available; nothing is kept after this page closes', e);
    return memoryKV();
  }
  const req = <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> =>
    new Promise((ok, no) => {
      const r = f(db.transaction('kv', mode).objectStore('kv'));
      r.onsuccess = () => ok(r.result as T);
      r.onerror = () => no(r.error);
    });
  return {
    get: k => req('readonly', s => s.get(k)),
    set: async (k, v) => void (await req('readwrite', s => s.put(v, k))),
    delete: async k => void (await req('readwrite', s => s.delete(k))),
    keys: async () => (await req<IDBValidKey[]>('readonly', s => s.getAllKeys())).map(String),
  };
}
