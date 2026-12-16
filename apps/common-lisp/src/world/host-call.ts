import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { transferRoots, type Machine } from './machine.ts';
import type { World } from './world.ts';

type Release<T> = (value: T) => void;
type Keep = (value: Word) => Word;
type Entry = { owner: object; data: unknown; close: () => void; uses: number; detach: () => void };

/** Capabilities valid for a single synchronous host call. The release function
 * identifies its resource type and is fixed by the registering host. */
export interface HostCall {
  own<T>(release: Release<T>, data: T): Word;
  borrow<T>(release: Release<T>, word: Word): T;
  close<T>(release: Release<T>, word: Word): void;
  /** NIL continues. A true value or pending transfer cancels the operation. */
  callback<A extends unknown[]>(fn: Word, inputs: (args: A, keep: Keep) => Word[]): (...args: A) => 0 | 1;
}

export type HostFunction = (args: Word[], call: HostCall) => Word[];

/** A World owns handles. Active leases and pending exits belong to the
 * particular invocation, including a recursive call on the same handle. */
export class HostCalls {
  private readonly handles = new Map<Word, Entry>();
  private retiring: (() => void)[] = [];
  private active = 0;
  private retained = 0;
  declare private readonly world: World;
  declare private readonly machine: Machine;

  constructor(w: World, m: Machine) {
    this.world = w;
    this.machine = m;
  }

  describe() {
    return { openHandles: this.handles.size + this.retiring.length, activeCalls: this.active, retainedCallbacks: this.retained };
  }

  /** A collector retirement must never run code that can enter the heap. */
  reap() {
    const batch = this.retiring;
    if (!batch.length) return;
    this.retiring = [];
    let error: unknown;
    for (const close of batch) {
      try { close(); } catch (e) { error ??= e; }
    }
    if (error) throw error;
  }

  assertIdle() {
    if (this.active) throw Error('host call is active');
    this.reap();
    if (this.handles.size) throw Error('foreign handle is open');
  }

  close() {
    if (this.active) throw Error('cannot close an active host call');
    for (const entry of this.handles.values()) {
      entry.detach();
      this.retiring.push(entry.close);
    }
    this.handles.clear();
    this.reap();
  }

  invoke(args: Word[], body: HostFunction): Word[] {
    this.reap();
    const w = this.world, h = w.heap, m = this.machine;
    const roots: Word[] = [], borrowed: Entry[] = [];
    const detach = h.roots(() => roots);
    let active = true, retained = 0, pending: { cause: unknown } | undefined;
    const check = () => { if (!active) throw Error('host call has returned'); };
    const entry = (owner: object, word: Word) => {
      check();
      const found = this.handles.get(word);
      if (!found || found.owner !== owner) fault('expected a live handle owned by this binding', 'ERROR');
      return found;
    };
    const call: HostCall = {
      own: (owner, data) => {
        check();
        // A constructor can return a new resource after a callback requested
        // an exit. No Lisp caller will receive that handle.
        if (pending) { owner(data); throw pending.cause; }
        const close = () => owner(data);
        try {
          const word = h.allocate('record', [w.package('CTK').intern('FOREIGN-HANDLE')]);
          roots.push(word);
          const release = h.attach(word, () => [], () => {
            this.handles.delete(word);
            this.retiring.push(close);
          });
          this.handles.set(word, { owner, data, close, uses: 0, detach: release });
          return word;
        } catch (cause) { close(); throw cause; }
      },
      borrow: <T>(owner: Release<T>, word: Word) => {
        const resource = entry(owner, word);
        resource.uses++;
        roots.push(word);
        borrowed.push(resource);
        return resource.data as T;
      },
      close: (owner, word) => {
        const resource = entry(owner, word);
        if (resource.uses) fault('cannot close a handle during a foreign call', 'ERROR');
        resource.detach();
        this.handles.delete(word);
        resource.close();
      },
      callback: (designator, inputs) => {
        check();
        const fn = h.kind(designator) === 'symbol' ? m.fn(designator) : designator;
        if (h.kind(fn) !== 'closure') typeFault(w, fn, 'FUNCTION', 'expected a callback');
        roots.push(fn);
        retained++;
        this.retained++;
        return (...raw) => {
          if (!active || pending) return 1;
          try {
            return h.scope(keep => {
              const packet = m.call(fn, inputs(raw, keep));
              return (packet[0] ?? w.nil) === w.nil ? 0 : 1;
            });
          } catch (cause) {
            // Do not unwind the suspended caller while C still uses its leases.
            pending = { cause };
            for (const word of transferRoots(cause)) roots.push(word);
            return 1;
          }
        };
      },
    };

    this.active++;
    try { return body(args, call); }
    finally {
      active = false;
      for (const resource of borrowed) resource.uses--;
      this.active--;
      this.retained -= retained;
      detach();
      if (pending) throw pending.cause;
    }
  }
}
