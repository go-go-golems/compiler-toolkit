// lib/mem7.js — Chapter 7's memory layer. Two parts:
//
// 1. Allocators that a kernel runs over a region of a guest's memory: bump, first fit, best fit, size classes, the
//    buddy system and slabs. Each hands out address ranges of [0, capacity) and keeps its bookkeeping outside the
//    region, so the guest cannot corrupt it. Each counts its probes (free blocks examined) and its extent (the highest
//    address it has handed out, which is what a linear memory that can only grow must be sized to).
//
//      const a = new FirstFit(); const p = a.alloc(24); a.free(p); a.extent; a.probes
//
// 2. A software MMU: `mmu(src)` is a compiler pass that routes every load and store of a flat-WAT program through a
//    page table in memory, and `Paging` is the kernel side: physical frames of 65,536 bytes in one memory shared by all
//    processes, a page table per process, page faults handled in the host, and fork with copy-on-write or eager copy.
//    It is defined below the allocators.
const { decode, validate, Machine, PAGE } = require('book:lib/machine');
const { wat } = require('book:lib/wat');

const ALIGN = 8;
const up = (n, a = ALIGN) => Math.ceil(n / a) * a;
const pow2 = (n) => 2 ** Math.ceil(Math.log2(n));

/* ---------- 1. allocators ---------- */
class Bump {
  constructor() { this.name = 'bump'; this.top = 0; this.probes = 0; this.live = new Map(); }
  alloc(n) { const a = this.top; this.top += up(n); this.live.set(a, up(n)); return a; }
  free(a) { this.live.delete(a); }                        // a bump allocator never reuses memory
  get extent() { return this.top; }
}

// A free list in address order. Freed blocks coalesce with free neighbours; a request no free block satisfies is
// carved from the top. `best` chooses the smallest block that fits instead of the first.
class FreeList {
  constructor(best = false) { this.name = best ? 'best fit' : 'first fit'; this.best = best; this.list = []; this.top = 0; this.hi = 0; this.probes = 0; this.live = new Map(); }
  alloc(n) {
    const size = up(n); let k = -1;
    for (let i = 0; i < this.list.length; i++) {
      this.probes++;
      const b = this.list[i];
      if (b.size >= size && (k < 0 || (this.best && b.size < this.list[k].size))) { k = i; if (!this.best || b.size === size) break; }
    }
    let a;
    if (k < 0) { a = this.top; this.top += size; }
    else { const b = this.list[k]; a = b.addr; if (b.size === size) this.list.splice(k, 1); else { b.addr += size; b.size -= size; } }   // split
    this.live.set(a, size); this.hi = Math.max(this.hi, a + size);
    return a;
  }
  free(a) {
    const size = this.live.get(a); this.live.delete(a);
    let i = 0; while (i < this.list.length && this.list[i].addr < a) i++;
    this.list.splice(i, 0, { addr: a, size });
    const nx = this.list[i + 1], pv = this.list[i - 1];
    if (nx && a + size === nx.addr) { this.list[i].size += nx.size; this.list.splice(i + 1, 1); }          // coalesce forward
    if (pv && pv.addr + pv.size === a) { pv.size += this.list[i].size; this.list.splice(i, 1); }          // and backward
    const last = this.list[this.list.length - 1];
    if (last && last.addr + last.size === this.top) { this.top = last.addr; this.list.pop(); }           // back into the top
  }
  get extent() { return this.hi; }
}
class FirstFit extends FreeList { constructor() { super(false); } }
class BestFit extends FreeList { constructor() { super(true); } }

// Size classes: every request is rounded up to a power of two from 16 to 8,192 bytes, and each class has its own
// free list. Blocks never move between classes and never coalesce. Larger requests are rounded to 8,192-byte units.
class SizeClass {
  constructor() { this.name = 'size classes'; this.classes = new Map(); this.top = 0; this.probes = 0; this.live = new Map(); }
  cls(n) { return n <= 8192 ? Math.max(16, pow2(n)) : up(n, 8192); }
  alloc(n) {
    const c = this.cls(n), fl = this.classes.get(c) || []; this.classes.set(c, fl); this.probes++;
    const a = fl.length ? fl.pop() : (this.top += c) - c;
    this.live.set(a, c); return a;
  }
  free(a) { const c = this.live.get(a); this.live.delete(a); this.classes.get(c).push(a); }
  get extent() { return this.top; }
}

// The buddy system (Knowlton, 1965): blocks of 2^k bytes, from 16 up to the arena's size. A block is split into two
// buddies; the buddy of the block at address a of size s is at a XOR s; a freed block merges with its buddy if the
// buddy is free, and the result with its buddy, and so on. The lowest free block of the smallest order that fits is used.
class Buddy {
  constructor(arena = 1 << 22) { this.name = 'buddy'; this.arena = arena; this.free_ = new Map([[arena, new Set([0])]]); this.probes = 0; this.live = new Map(); this.hi = 0; }
  alloc(n) {
    const size = Math.max(16, pow2(n));
    let s = size; while (s <= this.arena && !(this.free_.get(s) && this.free_.get(s).size)) { this.probes++; s *= 2; }
    if (s > this.arena) return null;
    this.probes++;
    const set = this.free_.get(s), a = Math.min(...set); set.delete(a);
    while (s > size) { s /= 2; if (!this.free_.has(s)) this.free_.set(s, new Set()); this.free_.get(s).add(a + s); }   // split: keep the low half
    this.live.set(a, size); this.hi = Math.max(this.hi, a + size); return a;
  }
  free(a) {
    let s = this.live.get(a); this.live.delete(a);
    while (s < this.arena) {
      const b = a ^ s, set = this.free_.get(s);
      if (!set || !set.has(b)) break;
      set.delete(b); a = Math.min(a, b); s *= 2;                                                              // merge with the buddy
    }
    if (!this.free_.has(s)) this.free_.set(s, new Set()); this.free_.get(s).add(a);
  }
  get extent() { return this.hi; }
}

// Slabs (Bonwick, 1994): one cache per object size (powers of two from 16 to 2,048 bytes). A cache grows by a slab of
// 4,096 bytes carved into equal objects, keeps a count of the objects in use in each slab, and gives a slab back when
// the count reaches zero. Slabs, and requests larger than 2,048 bytes, come from a first-fit allocator of 4,096-byte units.
class Slab {
  constructor() { this.name = 'slabs'; this.units = new FreeList(false); this.caches = new Map(); this.slabOf = new Map(); this.probes = 0; this.live = new Map(); }
  alloc(n) {
    if (n > 2048) { const sz = up(n, 4096), a = this.units.alloc(sz); this.probes = this.units.probes + this._p; this.live.set(a, sz); return a; }
    const c = Math.max(16, pow2(n)); let cache = this.caches.get(c); if (!cache) this.caches.set(c, (cache = []));
    let slab = cache.find((s) => s.free.length); this._p = (this._p || 0) + 1;
    if (!slab) { const base = this.units.alloc(4096); slab = { base, size: c, used: 0, free: [] }; for (let a = base + 4096 - c; a >= base; a -= c) slab.free.push(a); cache.push(slab); }
    const a = slab.free.pop(); slab.used++; this.slabOf.set(a, slab); this.live.set(a, c);
    this.probes = this.units.probes + this._p; return a;
  }
  free(a) {
    const size = this.live.get(a); this.live.delete(a);
    if (size > 2048) { this.units.free(a); return; }
    const slab = this.slabOf.get(a); this.slabOf.delete(a); slab.free.push(a); slab.used--;
    if (slab.used === 0) { const cache = this.caches.get(slab.size); cache.splice(cache.indexOf(slab), 1); this.units.free(slab.base); }   // reclaim the slab
  }
  get extent() { return this.units.extent; }
}

const ALLOCATORS = { bump: Bump, firstfit: FirstFit, bestfit: BestFit, sizeclass: SizeClass, buddy: Buddy, slab: Slab };

// Run a trace of { op: 'a' | 'f', id, size } through an allocator. Returns the address of every block, a time series
// of extent and live bytes (one entry per operation), and the peaks the chapter's fragmentation measure uses.
function replay(trace, A) {
  const a = typeof A === 'string' ? new ALLOCATORS[A]() : A, addr = new Map(), given = new Map(), blocks = [];
  let live = 0, liveGiven = 0, peakLive = 0, peakExtent = 0, atPeakLive = null; const series = [];
  trace.forEach((e, t) => {
    if (e.op === 'a') { const p = a.alloc(e.size); addr.set(e.id, p); const g = a.live.get(p); given.set(e.id, g); live += e.size; liveGiven += g; blocks.push({ id: e.id, addr: p, size: e.size, given: g, from: t, to: null }); }
    else { a.free(addr.get(e.id)); live -= sizeOf(trace, e.id); liveGiven -= given.get(e.id); blocks.find((b) => b.id === e.id).to = t; }
    if (live > peakLive) { peakLive = live; atPeakLive = { t, live, given: liveGiven, extent: a.extent }; }
    peakExtent = Math.max(peakExtent, a.extent);
    series.push({ t, live, given: liveGiven, extent: a.extent });
  });
  for (const b of blocks) if (b.to === null) b.to = trace.length;
  return { name: a.name, blocks, series, peakLive, peakExtent, atPeakLive, probes: a.probes, allocs: blocks.length,
    fragmentation: peakExtent / peakLive - 1, internal: atPeakLive.given / atPeakLive.live - 1 };
}
const sizeCache = new WeakMap();
function sizeOf(trace, id) { let m = sizeCache.get(trace); if (!m) { m = new Map(trace.filter((e) => e.op === 'a').map((e) => [e.id, e.size])); sizeCache.set(trace, m); } return m.get(id); }

module.exports = { Bump, FirstFit, BestFit, SizeClass, Buddy, Slab, ALLOCATORS, replay, up, pow2 };

/* ---------- 2. the software MMU ---------- */
// The pass. Every load and store of the program becomes a call of a helper the pass adds, which translates the
// virtual address through the process's page table and returns a physical address; the access itself is unchanged.
// A page table is 256 entries of 4 bytes, one per page of a 16 MiB virtual address space (addresses wrap modulo
// 2^24). An entry holds the physical address of a frame in its high 16 bits and three flags: present (1),
// writable (2) and copy-on-write (4). An entry without the flag the access needs calls the import os.fault(va, kind),
// kind 0 a read, 1 a write, 2 an access that would cross into the next page; the kernel returns the new entry or
// ends the process. With `tlb`, each helper first checks a one-entry cache of the last translation, two globals.
const PRESENT = 1, WRITABLE = 2, COW = 4, VPAGES = 256;
const WIDTH = { 'i32.load': 4, 'i32.load8_s': 1, 'i32.load8_u': 1, 'i32.load16_s': 2, 'i32.load16_u': 2, 'i32.store': 4, 'i32.store8': 1, 'i32.store16': 2 };

function helper(kind, w, tlb) {
  const t = kind === 'r' ? 'r' : 'w', L = [];
  L.push(`  (func $mmu_${kind}${w} (param $va i32) (result i32) (local $pte i32)`);
  if (w > 1) L.push('    local.get $va', '    i32.const 65535', '    i32.and', `    i32.const ${65536 - w}`, '    i32.gt_u', '    if',
    '      local.get $va', '      i32.const 2', '      call $mmu_fault', '      drop', '      unreachable', '    end');
  const walk = ['global.get $mmu_pt', 'local.get $va', 'i32.const 16', 'i32.shr_u', 'i32.const 255', 'i32.and', 'i32.const 2', 'i32.shl', 'i32.add',
    'i32.load', 'local.tee $pte',
    ...(kind === 'r' ? ['i32.const 1', 'i32.and', 'i32.eqz'] : ['i32.const 3', 'i32.and', 'i32.const 3', 'i32.ne']),
    'if', '  local.get $va', `  i32.const ${kind === 'r' ? 0 : 1}`, '  call $mmu_fault', '  local.set $pte', 'end',
    'local.get $pte', 'i32.const -65536', 'i32.and'];
  if (tlb) {
    L.push('    local.get $va', '    i32.const 16', '    i32.shr_u', `    global.get $tlb_${t}p`, '    i32.eq', '    if (result i32)', `      global.get $tlb_${t}b`, '    else');
    for (const x of walk) L.push('      ' + x);
    L.push('      local.tee $pte', `      global.set $tlb_${t}b`, '      local.get $va', '      i32.const 16', '      i32.shr_u', `      global.set $tlb_${t}p`, '      local.get $pte', '    end');
  } else for (const x of walk) L.push('    ' + x);
  L.push('    local.get $va', '    i32.const 65535', '    i32.and', '    i32.or)');
  return L;
}

function mmu(src, { tlb = false } = {}) {
  const orig = decode(wat(src));                      // the original's data segments and memory size, for the loader
  const lines = src.trimEnd().split('\n'), out = [], inserted = [], used = new Set();
  const add = (s, mark = true) => { out.push(s); if (mark) inserted.push(out.length - 1); };
  const lastImport = lines.reduce((k, L, i) => (/^\s*\(import\b/.test(L) ? i : k), 0);
  const storeFuncs = new Set(); let fn = -1;
  lines.forEach((L, i) => { if (/^\s*\(func\b/.test(L)) fn = i; else if (/^\s*i32\.store/.test(L)) storeFuncs.add(fn); });
  let accesses = 0;
  lines.forEach((L, i) => {
    const t = L.trim(), ind = L.match(/^\s*/)[0];
    if (/^(global\.(get|set)|call|local\.(get|set|tee))\s+\d/.test(t)) throw new Error(`line ${i + 1}: the MMU pass needs $names, not numbers`);
    if (/^\(data\b/.test(t)) return;                                                      // the loader places the data
    if (/^\(memory\b/.test(t)) { add(ind + '(memory 1)', false); return; }
    if (/^\(func\b/.test(t) && storeFuncs.has(i)) { add(L + ' (local $mmu_v i32)', false); return; }
    const m = t.match(/^(i32\.(?:load|store)\w*)((?:\s+(?:offset|align)=\d+)*)\s*(\)*)$/);
    if (m && WIDTH[m[1]]) {
      const op = m[1], w = WIDTH[op], off = +((m[2].match(/offset=(\d+)/) || [])[1] || 0), align = (m[2].match(/align=\d+/) || [''])[0], close = m[3];
      const kind = op.includes('store') ? 'w' : 'r'; used.add(kind + w); accesses++;
      if (kind === 'w') add(ind + 'local.set $mmu_v');
      if (off) { add(ind + `i32.const ${off}`); add(ind + 'i32.add'); }
      add(ind + `call $mmu_${kind}${w}`);
      if (kind === 'w') add(ind + 'local.get $mmu_v');
      add(ind + op + (align ? ' ' + align : '') + close, false);
      return;
    }
    if (/^memory\.(size|grow)$/.test(t)) throw new Error(`line ${i + 1}: ${t} needs the kernel's help under the MMU`);
    add(L, false);
    if (/^\(module\b/.test(t)) add('  (import "os" "fault" (func $mmu_fault (param i32 i32) (result i32)))');
    if (i === lastImport || (lastImport === 0 && /^\(module\b/.test(t))) {
      add('  (global $mmu_pt (mut i32) (i32.const 0))');
      if (tlb) for (const g of ['rp', 'rb', 'wp', 'wb']) add(`  (global $tlb_${g} (mut i32) (i32.const ${g.endsWith('p') ? -1 : 0}))`);
    }
  });
  // the helpers go before the module's closing parenthesis
  out[out.length - 1] = out[out.length - 1].replace(/\)$/, '');
  for (const k of [...used].sort()) for (const h of helper(k[0], +k.slice(1), tlb)) add(h);
  out[out.length - 1] += ')';
  return { text: out.join('\n'), inserted, accesses, helpers: [...used].sort(), data: orig.datas, pages: orig.memory ? orig.memory.min : 0 };
}

// The kernel side: physical memory of `frames` frames of 65,536 bytes, shared by every process. Frame 0 holds the
// page tables, 1 KiB per process; the others are user frames, handed out from a free list with a reference count each.
class Paging {
  constructor({ frames = 32, tlb = false, cow = true, flush = true, heap = FirstFit } = {}) {
    Object.assign(this, { tlb, cow, flush, Heap: heap });
    this.phys = new Uint8Array(frames * PAGE);
    this.freeFrames = []; for (let f = frames - 1; f >= 1; f--) this.freeFrames.push(f);
    this.refs = new Array(frames).fill(0);
    this.procs = []; this.queue = [];
    this.stats = { zeroFaults: 0, cowFaults: 0, bytesCopied: 0, framesUsed: 0, peakFrames: 0, translations: 0 };
    this.events = [];
  }
  pte(p, vpn) { return new DataView(this.phys.buffer).getUint32(p.pt + 4 * vpn, true); }
  setPte(p, vpn, v) { new DataView(this.phys.buffer).setUint32(p.pt + 4 * vpn, v >>> 0, true); }
  frame() {
    const f = this.freeFrames.pop(); if (f === undefined) throw new Error('out of physical memory');
    this.refs[f] = 1; this.stats.framesUsed++; this.stats.peakFrames = Math.max(this.stats.peakFrames, this.stats.framesUsed);
    this.phys.fill(0, f * PAGE, (f + 1) * PAGE); return f;
  }
  release(f) { if (--this.refs[f] === 0) { this.freeFrames.push(f); this.stats.framesUsed--; } }
  flushTlb(p) {                                                          // the kernel changed p's table: drop its cached translations
    if (!this.tlb || !this.flush) return;
    for (const g of ['tlb_rp', 'tlb_wp']) p.m.globals[p.g[g]] = -1;
  }
  imports(p) {
    const k = this;
    return { os: {
      putc: (c) => { p.out.push(c & 255); },
      fault: (va, kind) => k.fault(p, va >>> 0, kind),
      fork: () => { p.forking = true; return Machine.SUSPEND; },
      alloc: (n) => { const a = p.heap.alloc(n); return a === null ? 0 : 0x800000 + a; },
      free: (a) => { p.heap.free(a - 0x800000); },
    } };
  }
  // A page fault: the access needs a flag the page's entry does not have.
  fault(p, va, kind) {
    const { Trap } = require('book:lib/machine');
    const vpn = (va >>> 16) & (VPAGES - 1); let e = this.pte(p, vpn);
    this.events.push({ pid: p.pid, va, kind, before: e });
    if (kind === 2) throw new Trap(`segmentation fault: an access at 0x${va.toString(16)} crosses a page boundary`);
    if (!(e & PRESENT)) { const f = this.frame(); e = (f << 16) | PRESENT | WRITABLE; this.stats.zeroFaults++; }      // demand zero
    else if (kind === 1 && (e & COW)) {                                                                             // copy on write
      const f = e >>> 16;
      if (this.refs[f] > 1) { const g = this.frame(); this.phys.copyWithin(g * PAGE, f * PAGE, (f + 1) * PAGE); this.stats.bytesCopied += PAGE; this.release(f); e = (g << 16) | PRESENT | WRITABLE; }
      else e = (e & ~COW) | WRITABLE;                                                                               // the last sharer keeps it
      this.stats.cowFaults++;
    } else if (kind === 1) throw new Trap(`segmentation fault: a write to the read-only page at 0x${va.toString(16)}`);
    this.setPte(p, vpn, e); this.flushTlb(p);
    this.events[this.events.length - 1].after = e;
    return e | 0;
  }
  // Load a program: run the MMU pass, give the process a page table, and copy its data segments into its pages.
  spawn(src, { entry = '_start', args = [], name } = {}) {
    const r = mmu(src, { tlb: this.tlb });
    const p = { pid: this.procs.length + 1, name: name || `p${this.procs.length + 1}`, out: [], pt: 1024 * this.procs.length, entry, pass: r, heap: new this.Heap() };
    if (p.pt + 1024 > PAGE) throw new Error('too many processes for one frame of page tables');
    const mod = decode(wat(r.text)); p.mod = mod;
    mod.fnames = [...r.text.matchAll(/\(func \$(\w+)/g)].map((x) => x[1]);   // every function's name by index, imports first
    p.m = new Machine(mod, this.imports(p)); p.m.memory = this.phys;
    p.g = {}; this.globalIndex(p, r.text);
    p.m.globals[p.g.mmu_pt] = p.pt;
    for (const d of r.data) for (let i = 0; i < d.bytes.length; i++) this.poke(p, d.offset + i, d.bytes[i]);
    this.procs.push(p); this.queue.push(p);
    p.m.call(entry, args);
    return p.pid;
  }
  globalIndex(p, text) { let i = 0; for (const m of text.matchAll(/\(global \$(\w+)/g)) p.g[m[1]] = i++; }
  // write one byte of a process's virtual memory from the kernel (the loader), faulting the page in if needed
  poke(p, va, b) { const vpn = va >>> 16; let e = this.pte(p, vpn); if (!(e & PRESENT)) e = this.fault(p, va, 1); this.phys[(e >>> 16) * PAGE + (va & 0xffff)] = b; }
  peek(p, va) { const e = this.pte(p, va >>> 16); return e & PRESENT ? this.phys[(e >>> 16) * PAGE + (va & 0xffff)] : 0; }
  // fork: the child gets a copy of the parent's page table. With copy-on-write both share every frame, read-only;
  // without, the kernel copies every present page now.
  fork(parent) {
    const child = { pid: this.procs.length + 1, name: `${parent.name}'`, out: [], pt: 1024 * this.procs.length, entry: parent.entry, pass: parent.pass, mod: parent.mod, g: parent.g, heap: parent.heap };
    const save = parent.m.memory; parent.m.memory = new Uint8Array(0);
    const snap = parent.m.snapshot(); parent.m.memory = save;
    child.m = Machine.restore(parent.mod, this.imports(child), snap); child.m.memory = this.phys;
    child.m.globals[child.g.mmu_pt] = child.pt;
    for (let v = 0; v < VPAGES; v++) {
      let e = this.pte(parent, v); if (!(e & PRESENT)) continue;
      if (this.cow) { e = (e & ~WRITABLE) | (e & WRITABLE ? COW : 0); this.setPte(parent, v, e); this.setPte(child, v, e); this.refs[e >>> 16]++; }
      else { const f = e >>> 16, g = this.frame(); this.phys.copyWithin(g * PAGE, f * PAGE, (f + 1) * PAGE); this.stats.bytesCopied += PAGE; this.setPte(child, v, (g << 16) | (e & 0xffff)); }
    }
    this.flushTlb(parent); this.flushTlb(child);
    this.procs.push(child);
    return child;
  }
  // Run every process to the end, in order; a fork puts the child at the end of the queue and the parent continues.
  run(limit = 1e6) {
    while (this.queue.length) {
      const p = this.queue[0];
      p.m.run(limit);
      if (p.m.status === 'suspended' && p.forking) {
        p.forking = false; const c = this.fork(p);
        this.events.push({ pid: p.pid, fork: c.pid });
        p.m.resume(c.pid); c.m.resume(0); this.queue.push(c); continue;
      }
      this.queue.shift(); this.exit(p);
    }
    return this.result();
  }
  // a process that has ended gives back its frames: each present entry drops one reference
  exit(p) { for (let v = 0; v < VPAGES; v++) { const e = this.pte(p, v); if (e & PRESENT) { this.release(e >>> 16); this.setPte(p, v, 0); } } }
  result() {
    return { stats: { ...this.stats }, events: this.events, procs: this.procs.map((p) => ({ pid: p.pid, name: p.name, status: p.m.status, result: p.m.result,
      output: String.fromCharCode(...p.out), steps: p.m.counters.steps, crossings: p.m.counters.crossings, error: p.m.trapped ? p.m.trapped.message : null })) };
  }
}

module.exports.mmu = mmu;
module.exports.Paging = Paging;
module.exports.PTE = { PRESENT, WRITABLE, COW, VPAGES };
