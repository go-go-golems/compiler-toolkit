import { checkSlot, definition, definitionEdges, fieldEdges, fields, type Definition, type Effective, type Fields, type Slot } from './class-forms.ts';
import { classFields } from './class-wire.ts';
import { entries, list, optional, row, value, type Read, type Ref } from './wire.ts';
import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';

export type Layout = Fields & { owner: Word; order: readonly Word[] };
type Descriptor = {
  direct: Definition; layout?: Layout; methods: Word[]; pending?: Slot[];
};

type SavedDescriptor = { direct: Definition; owner?: Word; methods: Word[]; pending?: Word[] };

function state() {
  const { definition, layout } = classFields();
  // Read and write in the same order because class cells can be shared.
  return row({
    unbound: value, versions: list(layout),
    classes: entries(value, row<SavedDescriptor>({
      direct: definition, owner: optional(value), methods: list(value), pending: optional(list(value)),
    })),
  });
}

function* directEdges(d: Descriptor) {
  if (d.layout) yield d.layout.owner;
  // Accessor handles are a weak removal index. Generics own active methods.
  yield* definitionEdges(d.direct);
}

function* layoutEdges(layout: Layout) {
  yield* layout.order;
  yield* fieldEdges(layout);
}

/** The class owns only its latest layout. An instance retains a historic
 * layout until its slots are used. Forward edges between versions let two
 * revisions that drop then restore the same name have distinct effects. */
export class Layouts {
  private readonly world: World;
  private readonly classes = new Map<Word, Descriptor>();
  private readonly versions = new Map<Word, Layout>();
  private unbound: Word;
  private readonly release: () => void;

  constructor(w: World) {
    this.world = w;
    this.unbound = w.uninterned('UNBOUND-SLOT');
    this.release = w.heap.worldRoots(() => [this.unbound]);
    this.register(w.types.requireClass(w.cl('STANDARD-OBJECT')));
    // The standard STREAM parent contributes no slots. Its CLOS subclasses
    // carry their own protocol state as standard instances.
    this.register(w.types.requireClass(w.cl('STREAM')));
  }

  close() { this.release(); }

  save(ref: Ref, include: (word: Word) => boolean, live: (word: Word) => boolean) {
    const classes = new Map<Word, SavedDescriptor>();
    for (const [cls, d] of this.classes) {
      if (!include(cls)) continue;
      classes.set(cls, {
        direct: d.direct, owner: d.layout?.owner, methods: d.methods.filter(live),
        pending: d.pending?.map(slot => slot.name),
      });
    }
    return state().write({ unbound: this.unbound, versions: [...this.versions.values()].filter(l => include(l.owner)), classes }, ref);
  }

  restore(data: unknown, read: Read) {
    const saved = state().read(data, read), h = this.world.heap;
    this.unbound = saved.unbound;
    this.classes.clear();
    this.versions.clear();
    for (const layout of saved.versions) {
      if (h.kind(layout.owner) !== 'cell' || !layout.order.length) throw Error('invalid class layout in image');
      let n = 0;
      for (const [name, slot] of layout.slots) {
        if (slot.name !== name || slot.index !== (slot.shared ? -1 : n++)) throw Error('invalid slot in image');
      }
      if (n !== layout.size) throw Error('invalid slot count in image');
      this.track(layout);
    }
    // Validate all historic chains once, including chains whose owner is
    // reachable only through a stale instance.
    const seen = new Set<Word>();
    for (const version of this.versions.values()) {
      let owner = version.owner;
      const path = new Set<Word>();
      while (owner !== this.world.nil && !seen.has(owner)) {
        if (path.has(owner) || this.versions.get(owner)?.order[0] !== version.order[0])
          throw Error('invalid class revision chain in image');
        path.add(owner);
        owner = h.get(owner, 0);
      }
      if (owner !== this.world.nil && this.versions.get(owner)?.order[0] !== version.order[0])
        throw Error('invalid class successor in image');
      for (const item of path) seen.add(item);
    }
    for (const [cls, item] of saved.classes) {
      if (!this.world.types.isClass(cls)) throw Error('invalid class owner in image');
      const d = this.register(cls);
      d.direct = item.direct;
      d.methods = item.methods;
      if (item.owner !== undefined) {
        d.layout = this.versions.get(item.owner);
        if (d.layout?.order[0] !== cls || h.get(item.owner, 0) !== this.world.nil)
          throw Error('invalid current class layout in image');
      }
      d.pending = item.pending?.map(name => {
        const slot = d.direct.slots.get(name);
        if (!slot?.shared) throw Error('invalid pending class slot in image');
        return slot;
      });
    }
  }

  private track(layout: Layout) {
    const { owner } = layout;
    this.versions.set(owner, layout);
    this.world.heap.attach(owner, () => layoutEdges(layout), () => { this.versions.delete(owner); });
  }

  private register(cls: Word) {
    const old = this.classes.get(cls);
    if (old) return old;
    const descriptor: Descriptor = { direct: definition(), methods: [] };
    this.classes.set(cls, descriptor);
    this.world.heap.attach(cls, () => directEdges(descriptor), () => { this.classes.delete(cls); });
    return descriptor;
  }

  has(cls: Word) { return this.classes.has(cls); }

  private descriptor(cls: Word) {
    const d = this.classes.get(cls);
    if (!d) fault('expected a standard instance class', 'ERROR');
    return d;
  }

  current(cls: Word) {
    const d = this.descriptor(cls);
    if (d.pending) this.world.types.classPrecedence(cls);
    return d.layout ?? this.build(cls, d);
  }

  /** Compute in CPL order. The first definition fixes allocation and
   * other single-valued options prefer the first declaration supplying one. */
  private build(cls: Word, d: Descriptor): Layout {
    const { types, heap, nil } = this.world;
    const order = types.classPrecedence(cls);
    const lineage = order.slice(0, -1).map(base => this.descriptor(base).direct);
    const owner = heap.allocate('cell', [nil]);
    const layout: Layout = { owner, order, ...fields(lineage) };
    this.track(layout);
    if (d.layout) heap.set(d.layout.owner, 0, owner);
    d.layout = layout;
    return layout;
  }

  /** An unresolved parent can postpone construction. Shared initializers
   * defined directly still run in the dynamic environment of DEFCLASS. */
  define(cls: Word, direct: Definition, evaluate: (fn: Word) => Word, obsolete: (c: Word) => void) {
    const d = this.register(cls);
    const fresh: Slot[] = [];
    for (const slot of direct.slots.values()) {
      if (!slot.shared) continue;
      const old = d.direct.slots.get(slot.name)?.shared;
      if (old) slot.shared = old;
      else {
        // A shared slot inherited before this definition must retain its
        // value but an overriding definition owns a distinct cell.
        const inherited = d.layout?.slots.get(slot.name)?.shared;
        if (inherited) slot.shared.value = inherited.value;
        else fresh.push(slot);
      }
    }
    d.direct = direct;
    const { types, heap } = this.world;
    const affected = new Map<Word, Descriptor>([[cls, d]]);
    for (const [child, other] of this.classes) {
      if (other.pending || other.layout?.order.includes(cls)) affected.set(child, other);
    }
    d.pending = fresh;
    // Rebuild only the layouts that depend on this definition. Snapshot
    // and root the affected class identities before invoking any hooks.
    heap.scope(keep => {
      for (const key of affected.keys()) keep(key);
      for (const [child, entry] of affected) {
        const pending = entry.pending ?? [];
        const resolved = types.classResolved(child);
        if (resolved) {
          // This forward reference has resolved. If precedence is
          // inconsistent, a later unrelated DEFCLASS must not retry it.
          entry.pending = undefined;
          const prior = entry.layout;
          if (prior) obsolete(child);
          if (entry.layout === prior) this.build(child, entry);
        } else {
          // A local :INITFORM can run now. Only inherited forms must wait.
          entry.pending = pending.filter(slot => slot.init === undefined);
        }
        for (const slot of pending) {
          const effective = resolved ? entry.layout?.slots.get(slot.name) : undefined;
          const init = slot.init ?? effective?.init;
          if (init === undefined) continue;
          const value = keep(evaluate(init));
          if (effective) checkSlot(this.world, effective, value);
          slot.shared!.value = value;
        }
      }
    });
    return d;
  }

  obsolete(cls: Word) {
    this.build(cls, this.descriptor(cls));
  }

  // Standard instance record = [private marker, class, layout owner, locals].
  // The sole sentinel is private. NIL is an ordinary bound value.
  allocate(cls: Word) {
    const layout = this.current(cls), { heap, types } = this.world;
    const values = heap.filled('vector', layout.size, this.unbound);
    return heap.allocate('record', [types.instanceTag, cls, layout.owner, values]);
  }

  of(obj: Word): Layout | undefined {
    const { heap, types } = this.world;
    if (heap.kind(obj) === 'record' && heap.length(obj) === 4 && heap.get(obj, 0) === types.instanceTag)
      return this.versions.get(heap.get(obj, 2));
  }

  next(layout: Layout) { return this.versions.get(this.world.heap.get(layout.owner, 0)); }

  read(obj: Word, slot: Effective): Word | undefined {
    if (slot.shared) return slot.shared.value;
    const h = this.world.heap;
    const value = h.get(h.get(obj, 3), slot.index);
    return value === this.unbound ? undefined : value;
  }

  /** Callers finish validation before this store. No Lisp can run between
   * choosing the final slot and writing into its layout. */
  write(obj: Word, slot: Effective, value?: Word) {
    const h = this.world.heap;
    if (slot.shared) slot.shared.value = value;
    else h.set(h.get(obj, 3), slot.index, value ?? this.unbound);
  }

  /** Keep the vector separate from the instance so a previous-state copy
   * can retain it during CHANGE-CLASS. The caller roots discarded values. */
  move(obj: Word, old: Layout, target: Layout) {
    const h = this.world.heap;
    const local = Array<Word>(target.size).fill(this.unbound);
    for (const slot of target.slots.values()) {
      if (slot.shared) continue;
      const source = old.slots.get(slot.name);
      if (source) local[slot.index] = this.read(obj, source) ?? this.unbound;
    }
    const values = h.allocate('vector', local);
    h.set(obj, 1, target.order[0]);
    h.set(obj, 2, target.owner);
    h.set(obj, 3, values);
  }
}

export function added(old: Layout, target: Layout) {
  return [...target.slots.values()].filter(s => !s.shared && !old.slots.has(s.name)).map(s => s.name);
}
