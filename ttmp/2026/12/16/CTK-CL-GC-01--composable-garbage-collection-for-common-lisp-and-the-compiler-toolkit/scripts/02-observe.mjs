// Ticket-only instrumentation at the JavaScript boundary of one NativeHeap.
// Never retain an arena, provider, word, or slot lookup across the slide.
import assert from 'node:assert/strict';
import { NativeHeap } from '@go-go-golems/ctk-common-lisp/node-heap';
import { replay } from './07-index.mjs';

function windowAfter(old) {
  return {old, stores:new Set(), copies:new Set(), scalarWrites:0, bulkWrites:0};
}

function sample(g, scan, window) {
  const {starts, types, arena, strong, weakKind} = g;
  const {old, stores, copies} = window;
  const total = types.length, boundary = starts[old];
  const index = new Map();
  for (let i=0; i<total; ++i) index.set(arena[starts[i]],i);
  const young = word => {
    const i = index.get(word);
    return i >= old ? i : undefined;
  };
  const data = {
    beforeObjects:total, beforeWords:starts[total], oldObjects:old, oldWords:boundary,
    youngObjects:total-old, youngWords:starts[total]-boundary,
    liveOld:0, liveOldWords:0, liveYoung:0, liveYoungWords:0,
    roots:0, youngRoots:0, scalarWrites:window.scalarWrites, bulkWrites:window.bulkWrites,
    scalarOwners:stores.size, bulkOwners:copies.size, oldFields:0, dirtyFields:0,
    oldToYoung:0, unrecorded:0, oldWeak:0, oldWeakToYoung:0,
    registrations:g.metadata.size, providers:0, providerFields:0, oldSide:0, youngSide:0, immediateSide:0,
  };
  const trace = {roots:[], stores:[], copies:[], side:[], fields:[], live:new Map()};

  // Record only callbacks the existing scanner actually invokes. The host
  // map preserves registration order and iterator order. There is no second
  // pass over the providers, which need not be repeatable.
  const metadata = new Map();
  for (const [owner, side] of g.metadata) {
    metadata.set(owner, { *edges() {
      ++data.providers;
      const slot = index.get(owner);
      for (const w of side.edges()) {
        ++data.providerFields;
        const id = young(w);
        if (id !== undefined) {
          if (slot === undefined) ++data.immediateSide;
          else if (slot < old) ++data.oldSide;
          else ++data.youngSide;
          trace.side.push([slot >= old ? slot : null, id]);
        }
        yield w;
      }
    }});
  }
  const marked = scan({...g, metadata, roots(visit) {
    g.roots(word => {
      ++data.roots;
      const id = young(word);
      if (id !== undefined) { ++data.youngRoots; trace.roots.push([null,id]); }
      visit(word);
    });
  }});
  assert.equal(marked.owners.size,data.providers);
  // Keep only live source objects. This is conditional on full old
  // liveness and says nothing about retention from dead, dirty sources.
  for (let i=0; i<total; ++i) {
    if (!marked.slots[i]) continue;
    const start = starts[i], end = starts[i+1], kind = types[i];
    const wasOld = i < old;
    if (wasOld) {
      ++data.liveOld;
      data.liveOldWords += end-start;
      if (kind === weakKind) {
        ++data.oldWeak;
        if (young(arena[start+1]) !== undefined) ++data.oldWeakToYoung;
      }
    } else {
      ++data.liveYoung;
      data.liveYoungWords += end-start;
      trace.live.set(i,end-start);
    }
    const first = strong[kind];
    if (!first) continue;
    if (wasOld) {
      data.oldFields += end-start-first;
      if (stores.has(i) || copies.has(i)) data.dirtyFields += end-start-first;
    }
    for (let at=start+first; at<end; ++at) {
      const target = young(arena[at]);
      if (target === undefined) continue;
      assert.equal(marked.slots[target],1);
      if (!wasOld) { trace.fields.push([i,target]); continue; }
      ++data.oldToYoung;
      if (stores.has(i)) trace.stores.push([null,target]);
      if (copies.has(i)) trace.copies.push([null,target]);
      if (!stores.has(i) && !copies.has(i)) ++data.unrecorded;
    }
  }
  return {data, trace, marked};
}

export class ObservedHeap extends NativeHeap {
  #window = windowAfter(0);
  #deliver;
  observe(callback) { this.#deliver = callback; return this; }
  set(w, i, field) {
    super.set(w,i,field);
    const slot = this.slot(w);
    ++this.#window.scalarWrites;
    if (slot < this.#window.old) this.#window.stores.add(slot);
    return this;
  }
  copyStorage(from, src, to, dst, count) {
    super.copyStorage(from,src,to,dst,count);
    const slot = this.slot(to);
    if (count > 0) {
      ++this.#window.bulkWrites;
      if (slot < this.#window.old) this.#window.copies.add(slot);
    }
  }
  compact(args) {
    const scan = this.scan;
    let observed;
    if (this.#deliver) this.scan = g => {
      observed = sample(g,scan,this.#window);
      observed.data.indexCheck = replay(this,g,this.#window.old,observed.marked);
      return observed.marked;
    };
    const before = this.describe();
    try { super.compact(args); } finally { this.scan = scan; }
    const after = this.describe();
    this.#window = windowAfter(after.objects);
    if (this.#deliver) {
      const {data, trace} = observed;
      data.movedWords = after.movedWords - before.movedWords;
      data.reclaimedWords = after.reclaimedWords - before.reclaimedWords;
      assert.equal(data.liveOld+data.liveYoung,after.objects);
      assert.equal(data.liveOldWords+data.liveYoungWords,after.usedWords);
      assert.equal(data.reclaimedWords,data.beforeWords-after.usedWords);
      assert.equal(data.unrecorded,0);
      this.#deliver(data,trace);
    }
  }
}
