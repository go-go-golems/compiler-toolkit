// The plan owns declarations. Each build gets a private graph, and each
// invocation gets a detached, slot-local record of one completed mark.
import { tk, Collection, Documented } from '@go-go-golems/compiler-toolkit';

class Source extends Documented {
  constructor(name, read) {
    super();
    this.name = name;
    this.read = read;
  }
  describe() { return this.name; }
}

class Variant extends Documented {
  #inputs = new Map();
  constructor(name) { super(); this.name = name; }
  use(...parts) {
    for (const part of parts) {
      if (typeof part === 'function') part(this);
      else {
        if (this.#inputs.has(part.name) && this.#inputs.get(part.name) !== part)
          throw Error('conflicting source ' + part.name);
        this.#inputs.set(part.name, part);
      }
    }
    return this;
  }
  sources() { return new Collection('source', this.#inputs, s => s.name); }
  describe() { return {name:this.name, sources:this.sources().describe()}; }
  settings() { return this.describe(); }
}

// A root has no young predecessor. The other arcs are young -> young.
// This computes coverage on the trace. It can neither publish nor free.
function coverage(trace, ...sources) {
  const seen = new Set(), edges = new Map();
  for (const group of [trace.fields, ...sources]) {
    for (const [parent, child] of group) {
      if (parent === null) seen.add(child);
      else {
        if (!edges.has(parent)) edges.set(parent, []);
        edges.get(parent).push(child);
      }
    }
  }
  // ECMAScript Set iteration visits identities appended during traversal.
  for (const parent of seen)
    for (const child of edges.get(parent) ?? []) seen.add(child);
  let missing = 0, missingWords = 0;
  for (const [child, words] of trace.live) {
    if (!seen.has(child)) { ++missing; missingWords += words; }
  }
  return {missing, missingWords, extra:seen.size - (trace.live.size - missing)};
}

class Study extends Documented {
  #variants = new Map();
  constructor(name) { super(); this.name = name; }
  variant(name, define) {
    if (this.#variants.has(name)) throw Error('duplicate variant ' + name);
    const v = new Variant(name);
    define(v);
    this.#variants.set(name, v);
    return this;
  }
  variants() { return new Collection('variant', this.#variants, v => v.name); }
  describe() { return {name:this.name, variants:this.variants().describe()}; }
  settings() { return this.describe(); }
  build() {
    const dag = tk.graph(this.name).node('trace', () => { throw Error('supply a completed trace'); });
    const used = new Map(), outputs = [];
    for (const v of this.variants()) {
      const deps = ['trace'];
      for (const s of v.sources()) {
        const key = 'source/' + s.name;
        if (used.has(key) && used.get(key) !== s) throw Error('conflicting source ' + s.name);
        if (!used.has(key)) dag.node(key, ['trace'], s.read);
        used.set(key, s);
        deps.push(key);
      }
      dag.node('variant/' + v.name, deps, coverage);
      outputs.push(v.name);
    }
    return trace => {
      dag.set('trace', trace);
      return Object.fromEntries(outputs.map(k => [k, dag.get('variant/' + k)]));
    };
  }
}

export const study = name => new Study(name);
export const source = (name, read) => new Source(name, read);

export const roots = source('roots', t => t.roots).doc({summary:'Root words in the young suffix.'});
export const stores = source('stores', t => t.stores).doc({summary:'Old owners changed by set.'});
export const copies = source('copies', t => t.copies).doc({summary:'Old destinations of copyStorage.'});
export const side = source('side', t => t.side).doc({summary:'Edges from observed host metadata.'});

export const writes = v => v.use(roots, stores, copies);
export function census() {
  const plan = study('young coverage')
    .variant('direct', v => v.use(roots))
    .variant('scalar', v => v.use(roots, stores))
    .variant('arena', writes)
    .variant('observed', v => v.use(writes, side))
    .doc({summary:'Count the live young objects that each discovery rule missed.'});
  plan.variants().get('observed').doc(({params}) => ({
    summary:'Include ' + params.sources.join(', ') + ' from a completed full trace.',
    detail:'The observed host set depends on old liveness. This is a diagnostic.',
  }));
  return plan;
}
