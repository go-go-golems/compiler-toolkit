import { definition, fields, type Definition, type Slot } from './class-forms.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';

type Effective = {
  name: Word; keys: Set<Word>; types: Word[]; init?: Word;
  shared?: Slot['shared']; index: number;
};
export type Layout = {
  owner: Word; order: readonly Word[]; size: number;
  slots: Map<Word, Effective>; defaults: Map<Word, Word>;
};
type Descriptor = {
  direct: Definition; layout?: Layout; methods: Word[]; pending?: Slot[];
};

function* directEdges(d: Descriptor) {
  if (d.layout) yield d.layout.owner;
  // Accessor handles are a weak removal index. Generics own active methods.
  const { slots, defaults, access, doc } = d.direct;
  if (doc !== undefined) yield doc;
  yield* defaults.keys();
  yield* defaults.values();
  yield* access.keys();
  for (const slot of slots.values()) {
    yield slot.name;
    yield* slot.keys;
    if (slot.init !== undefined) yield slot.init;
    if (slot.type !== undefined) yield slot.type;
    if (slot.doc !== undefined) yield slot.doc;
    if (slot.shared?.value !== undefined) yield slot.shared.value;
  }
}

function* layoutEdges(layout: Layout) {
  yield* layout.order;
  yield* layout.defaults.keys();
  yield* layout.defaults.values();
  for (const slot of layout.slots.values()) {
    yield slot.name;
    yield* slot.types;
    yield* slot.keys;
    if (slot.init !== undefined) yield slot.init;
    if (slot.shared?.value !== undefined) yield slot.shared.value;
  }
}

/** The class owns only its latest layout. An instance retains a historic
 * layout until its slots are used. Forward edges between versions let two
 * revisions that drop then restore the same name have distinct effects. */
export class Layouts {
  private readonly world: World;
  private readonly classes = new Map<Word, Descriptor>();
  private readonly versions = new Map<Word, Layout>();
  private readonly unbound: Word;
  private readonly release: () => void;

  constructor(w: World) {
    this.world = w;
    this.unbound = w.uninterned('UNBOUND-SLOT');
    this.release = w.heap.roots(() => [this.unbound]);
    this.register(w.types.requireClass(w.cl('STANDARD-OBJECT')));
  }

  close() { this.release(); }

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
    const slots = new Map<Word, Effective>(), defaults = new Map<Word, Word>();
    let size = 0;
    for (const [name, declarations] of fields(lineage)) {
      const { shared } = declarations[0];
      slots.set(name, {
        name, shared, index: shared ? -1 : size++,
        keys: new Set(declarations.flatMap(s => s.keys)),
        types: declarations.flatMap(s => s.type === undefined ? [] : [s.type]),
        init: declarations.find(s => s.init !== undefined)?.init,
      });
    }
    for (const ancestor of lineage)
      for (const [name, init] of ancestor.defaults) if (!defaults.has(name)) defaults.set(name, init);
    const owner = heap.allocate('cell', [nil]);
    const layout: Layout = { owner, order, size, slots, defaults };
    this.versions.set(owner, layout);
    heap.attach(owner, () => layoutEdges(layout), () => { this.versions.delete(owner); });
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
          if (effective) this.check(effective, value);
          slot.shared!.value = value;
        }
      }
    });
    return d;
  }

  obsolete(cls: Word) {
    this.build(cls, this.descriptor(cls));
  }

  private check(slot: Effective, value: Word) {
    for (const type of slot.types)
      if (!this.world.types.matches(value, type)) typeFault(this.world, value, type, 'invalid slot value');
  }

  // Standard instance record = [private marker, class, layout owner, locals].
  // The sole sentinel is private. NIL is an ordinary bound value.
  allocate(cls: Word) {
    const layout = this.current(cls), { heap, types } = this.world;
    const values = heap.allocate('vector', Array<Word>(layout.size).fill(this.unbound));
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

  write(obj: Word, slot: Effective, value?: Word) {
    const h = this.world.heap;
    if (value !== undefined && slot.types.length) h.scope(keep => this.check(slot, keep(value)));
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
