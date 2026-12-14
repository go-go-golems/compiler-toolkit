// worker.ts — the compiler worker's plumbing: the worker serves a CompilerAdapter over postMessage (serveAdapter), the
// page calls it (WorkerClient, adapterClient). A call is { id, method, args }; the reply is { id, ok, value } or
// { id, ok: false, error }, with { id, progress } notes before it. The first call, 'init', makes the adapter from what
// the page sends (the packed data). Results are copied, not transferred: the adapter may keep them in its caches.

import type { CompilerAdapter } from './adapter.ts';

export interface Call {
  id: number;
  method: string;
  /** ID of the compile call whose graph this request inspects on this worker. */
  run?: number;
  args: unknown[];
}
export type Reply = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string } | { id: number; progress: string };

interface Port {
  postMessage(m: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent) => void) | null;
}

/** in the worker: answer calls with the adapter `make` returns for 'init' */
export function serveAdapter(make: (init: unknown, progress: (note: string) => void) => Promise<CompilerAdapter>, port: Port = self as unknown as Port): void {
  let adapter: Promise<CompilerAdapter> | null = null;
  let run = 0;
  // calls run one at a time, in order (a compile and the output after it share the program)
  let queue: Promise<unknown> = Promise.resolve();
  port.onmessage = (e: MessageEvent) => {
    const c = e.data as Call;
    const progress = (note: string) => port.postMessage({ id: c.id, progress: note } satisfies Reply);
    queue = queue.then(async () => {
      try {
        let value: unknown;
        if (c.method === 'init') {
          run = 0;
          adapter = make(c.args[0], progress);
          const a = await adapter;
          value = { name: a.name, targets: a.targets };
        } else {
          if (!adapter) throw new Error('the worker was not initialized');
          if (c.method === 'compile') run = c.id;
          else if (c.run !== undefined && c.run !== run) throw Error('The requested compile is no longer active.');
          const a = (await adapter) as unknown as Record<string, (...x: unknown[]) => Promise<unknown>>;
          if (typeof a[c.method] !== 'function') throw new Error(`no method ${c.method}`);
          value = await a[c.method](...c.args, progress);
        }
        // copied, not transferred: an adapter may keep what it returns (ctk's caches each target's output), and a
        // transferred buffer would be detached in its cache, so the next request for it fails (PR #21 review)
        port.postMessage({ id: c.id, ok: true, value } satisfies Reply);
      } catch (err) {
        port.postMessage({ id: c.id, ok: false, error: String((err as Error)?.stack ?? err) } satisfies Reply);
      }
    });
  };
}

/** in the page: calls to a worker, each a promise; progress notes go to the call's callback */
export class WorkerClient {
  declare port: Port;
  declare next: number;
  declare pending: Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; progress?: (note: string) => void }>;
  constructor(port: Port) {
    this.port = port;
    this.next = 1;
    this.pending = new Map();
    port.onmessage = (e: MessageEvent) => {
      const r = e.data as Reply;
      const p = this.pending.get(r.id);
      if (!p) return;
      if ('progress' in r) {
        p.progress?.(r.progress);
        return;
      }
      this.pending.delete(r.id);
      if (r.ok) p.resolve(r.value);
      else p.reject(new Error(r.error));
    };
  }
  call<T>(method: string, args: unknown[] = [], progress?: (note: string) => void, transfer: Transferable[] = [], run?: number): Promise<T> {
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, progress });
      this.port.postMessage({ id, method, args, run } satisfies Call, transfer);
    });
  }
  /** fail every pending call (the worker was stopped) */
  abort(why: string): void {
    for (const p of this.pending.values()) p.reject(new Error(why));
    this.pending.clear();
  }
}

/** a CompilerAdapter's methods as calls to a worker */
export function adapterClient(w: WorkerClient): Omit<CompilerAdapter, 'name' | 'targets'> {
  let run = 0;
  return {
    compile: (files, spec, progress) => {
      run = w.next;
      return w.call('compile', [files, spec], progress);
    },
    output: (target, progress) => w.call('output', [target], progress, [], run),
    lineage: (ir, fn, ref) => w.call('lineage', [ir, fn, ref], undefined, [], run),
    file: path => w.call('file', [path], undefined, [], run),
  };
}
