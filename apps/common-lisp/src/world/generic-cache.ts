import { Documented } from '@go-go-golems/compiler-toolkit';
import { eql } from './equality.ts';
import { select, type Generic, type Selection } from './generic-dispatch.ts';
import type { Word } from './heap.ts';
import type { Cell, World } from './world.ts';

type Policy = 'direct' | 'last' | 'two';
/** Keep the fluent public handle narrow after chaining doc() or policy(). */
export interface DispatchControl extends Documented<{ mode: Policy }> {
  policy(mode: Policy): this;
  clear(): void;
  describe(): ReturnType<Dispatch['describe']>;
}

type Key = (Word | undefined)[];
type Slot = { key: Key; selection: Selection };
type Entry = {
  revision: number;
  classes: number;
  definition?: Cell;
  version?: number;
  eql: { position: number; candidates: Word[] }[];
  probe: Key;
  slots: Slot[];
};

/** The identity of a matching EQL specializer belongs to the method,
 * unlike an arbitrary argument (which may be short-lived). */
function matching(w: World, candidates: Word[], value: Word) {
  return candidates.find(x => eql(w.heap, x, value));
}

function matches(a: Key, b: Key) {
  // Both keys belong to one revision, so their shape is identical.
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Cache only the result of the ordinary selector. Argument and keyword
 * validation, method execution and next-method activations are per call.
 * Keys belong to collectible generic functions. Their retirement deletes
 * host entries, and only a still-valid selection contributes a plan edge. */
export class Dispatch extends Documented<{ mode: Policy }> implements DispatchControl {
  private readonly world: World;
  private readonly entries = new Map<Generic, Entry>();
  private mode: Policy = 'two';
  private hits = 0;
  private misses = 0;
  private comparisons = 0;
  private selected = 0;
  private invalidations = 0;
  private replacements = 0;

  constructor(world: World) {
    super();
    this.world = world;
    this.doc(({ params }) => ({
      summary: 'Select applicable methods for each generic call.',
      detail: {
        direct: 'Search the method list on every call.',
        last: 'Retain the last selection per generic.',
        two: 'Retain the two most recent selections per generic.',
      }[params.mode],
      examples: ["session.dispatch().policy('direct')", 'session.dispatch().describe()'],
    }));
  }

  protected settings() { return { mode: this.mode }; }

  policy(mode: Policy): this {
    this.mode = mode;
    this.clear();
    return this;
  }

  clear() {
    this.entries.clear();
    this.hits = this.misses = this.comparisons = this.selected = this.invalidations = this.replacements = 0;
  }

  retire(g: Generic) { this.entries.delete(g); }

  private valid(g: Generic, entry: Entry) {
    if (g.revision !== entry.revision || entry.definition?.version !== entry.version) return false;
    const types = this.world.types;
    if (types.classVersion === entry.classes) return true;
    // Reuse the exact precedence lists that participated in the search.
    // They include ancestors of the arguments even when no method on one
    // of those ancestors was applicable. No callbacks or heap allocations.
    for (const slot of entry.slots)
      for (const order of slot.selection.precedence)
        if (!types.currentOrder(order)) return false;
    return true;
  }

  *references(g: Generic) {
    const entry = this.entries.get(g);
    if (!entry || !this.valid(g, entry)) return;
    for (const { selection } of entry.slots)
      if (selection.plan !== undefined) yield selection.plan;
  }

  describe() {
    let retained = 0;
    for (const [g, entry] of this.entries) if (this.valid(g, entry)) retained += entry.slots.length;
    return { mode: this.mode, hits: this.hits, misses: this.misses, selected: this.selected, comparisons: this.comparisons,
      replacements: this.replacements, invalidations: this.invalidations, retained };
  }

  private search(g: Generic, args: Word[]) {
    this.misses++;
    this.comparisons += g.methods.length;
    return select(this.world, g, args);
  }

  select(g: Generic, args: Word[]): Selection {
    const selection = this.lookup(g, args);
    this.selected += selection.methods.length;
    return selection;
  }

  private entry(g: Generic) {
    const w = this.world, prior = this.entries.get(g);
    if (prior && this.valid(g, prior)) {
      prior.classes = w.types.classVersion;
      return prior;
    }
    if (prior) this.invalidations++;
    const definition = g.combination.length ? w.symbol(g.combination[0]).methodCombination : undefined;
    const entry: Entry = {
      revision: g.revision, classes: w.types.classVersion, definition, version: definition?.version,
      probe: [], eql: [], slots: [],
    };
    for (const position of g.order) {
      const candidates: Word[] = [];
      for (const m of g.methods) {
        const spec = m.specializers[position];
        if ('eql' in spec) candidates.push(spec.eql);
      }
      if (candidates.length) entry.eql.push({ position, candidates });
    }
    this.entries.set(g, entry);
    return entry;
  }

  private lookup(g: Generic, args: Word[]): Selection {
    if (this.mode === 'direct') return this.search(g, args);
    const entry = this.entry(g), { probe, slots } = entry, w = this.world;
    // Compute each class and each EQL match only once, even on a second
    // slot hit. The scratch key is never used beyond this lookup.
    let k = 0;
    for (const i of g.order) probe[k++] = w.types.classOf(args[i]);
    for (const { position, candidates } of entry.eql)
      probe[k++] = matching(w, candidates, args[position]);

    if (slots[0] && matches(probe, slots[0].key)) {
      this.hits++;
      return slots[0].selection;
    }
    const prior = slots[0];
    if (slots[1] && matches(probe, slots[1].key)) {
      this.hits++;
      slots[0] = slots[1];
      slots[1] = prior;
      return slots[0].selection;
    }

    // The two alternating traffic patterns warrant one extra slot. Reuse
    // its storage on eviction, never the previous Selection object. A
    // caller may still be compiling that object's effective method.
    const selection = this.search(g, args);
    const victim = slots[this.mode === 'last' ? 0 : 1];
    if (victim) {
      this.replacements++;
      entry.probe = victim.key;
      victim.key = probe;
      victim.selection = selection;
      slots[0] = victim;
    } else {
      entry.probe = [];
      slots[0] = { key: probe, selection };
    }
    if (this.mode === 'two' && prior) slots[1] = prior;
    return selection;
  }
}
