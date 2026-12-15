import { eql } from './equality.ts';
import { select, type Generic, type Selection } from './generic-dispatch.ts';
import type { Word } from './heap.ts';
import type { Cell, World } from './world.ts';

type Policy = 'direct' | 'last';
type Entry = {
  revision: number;
  classes: number;
  definition?: Cell;
  version?: number;
  types: Word[];
  eql: { position: number; candidates: Word[]; match?: Word }[];
  selection: Selection;
};

/** The identity of a matching EQL specializer belongs to the method,
 * unlike an arbitrary argument (which may be short-lived). */
function matching(w: World, candidates: Word[], value: Word) {
  return candidates.find(x => eql(w.heap, x, value));
}

/** Cache only the result of the ordinary selector. Argument and keyword
 * validation, method execution and next-method activations are per call.
 * Keys belong to collectible generic functions. Their retirement deletes
 * host entries, and only a still-valid selection contributes a plan edge. */
export class Dispatch {
  private readonly world: World;
  private readonly entries = new Map<Generic, Entry>();
  private mode: Policy = 'direct';
  private hits = 0;
  private misses = 0;
  private comparisons = 0;
  private selected = 0;
  private invalidations = 0;
  private replacements = 0;

  constructor(world: World) { this.world = world; }

  policy(mode: Policy) {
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
    return g.revision === entry.revision && this.world.types.classVersion === entry.classes &&
      entry.definition?.version === entry.version;
  }

  *references(g: Generic) {
    const entry = this.entries.get(g);
    if (entry?.selection.plan !== undefined && this.valid(g, entry)) yield entry.selection.plan;
  }

  describe() {
    let retained = 0;
    for (const [g, entry] of this.entries) if (this.valid(g, entry)) retained++;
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

  private lookup(g: Generic, args: Word[]): Selection {
    if (this.mode === 'direct') return this.search(g, args);
    const w = this.world;
    const last = this.entries.get(g);
    if (last && this.valid(g, last)) {
      for (const i of g.order) {
        if (w.types.classOf(args[i]) !== last.types[i]) return this.replace(g, args, last);
      }
      for (const { position, candidates, match } of last.eql) {
        if (matching(w, candidates, args[position]) !== match) return this.replace(g, args, last);
      }
      this.hits++;
      return last.selection;
    }
    if (last) this.invalidations++;
    const definition = g.combination.length ? w.symbol(g.combination[0]).methodCombination : undefined;
    const entry: Entry = {
      revision: g.revision, classes: w.types.classVersion, definition, version: definition?.version,
      types: [], eql: [], selection: this.search(g, args),
    };
    for (const position of g.order) {
      entry.types[position] = w.types.classOf(args[position]);
      const candidates: Word[] = [];
      for (const m of g.methods) {
        const spec = m.specializers[position];
        if ('eql' in spec) candidates.push(spec.eql);
      }
      if (candidates.length) entry.eql.push({ position, candidates, match: matching(w, candidates, args[position]) });
    }
    this.entries.set(g, entry);
    return entry.selection;
  }

  private replace(g: Generic, args: Word[], entry: Entry) {
    this.replacements++;
    const selected = this.search(g, args);
    // Updating the key is safe. Never rewrite the previous selection, which
    // may still be held by a recursive caller or an escaped next function.
    for (const i of g.order) entry.types[i] = this.world.types.classOf(args[i]);
    for (const e of entry.eql) e.match = matching(this.world, e.candidates, args[e.position]);
    return entry.selection = selected;
  }
}
