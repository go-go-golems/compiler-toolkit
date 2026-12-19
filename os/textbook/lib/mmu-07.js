// lib/mmu-07.js — measurements of Chapter 7's software MMU, shared by its figures, sketches and check. `trace` runs
// programs on a fresh Paging kernel (lib/mem7.js) one step at a time and records every memory access the program
// made: each is a call of a helper the MMU pass added, so the record has the virtual address, the kind and width of
// the access, whether the one-entry TLB hit, whether the kernel took a page fault, and the physical address returned.
const M = require('book:lib/mem7');

function trace(src, { tlb = false, cow = true, flush = true, entry = '_start', args = [], frames = 32, snapshots = false } = {}) {
  const k = new M.Paging({ tlb, cow, flush, frames });
  k.spawn(src, { entry, args });
  const accesses = [], forks = [], tables = [], exits = [];
  const nfaults = () => k.events.filter((x) => x.kind !== undefined).length;
  const snap = () => (snapshots ? { procs: k.procs.map((p) => ({ pid: p.pid, ptes: Array.from({ length: M.PTE.VPAGES }, (_, v) => k.pte(p, v)) })), refs: k.refs.slice(), stats: { ...k.stats }, out: k.procs.map((p) => String.fromCharCode(...p.out)) } : null);
  while (k.queue.length) {
    const p = k.queue[0], m = p.m, code = (i) => m.mod.funcs[i - m.mod.imports.length].code, open = [];
    while (m.running) {
      const depth = m.frames.length, e = m.step();
      if (e.op === 'call' && !e.crossing) {
        const callee = code(e.func)[e.pc].imm, name = m.mod.fnames[callee];
        if (name.startsWith('mmu_')) open.push({ pid: p.pid, va: m.frames[m.frames.length - 1].locals[0] >>> 0, kind: name[4], width: +name.slice(5), hit: false, f0: nfaults(), depth });
      } else if (e.op === 'global.get' && k.tlb && open.length) {
        const c = code(e.func); if ((c[e.pc].imm === p.g.tlb_rb || c[e.pc].imm === p.g.tlb_wb) && c[e.pc + 1].op === 'else') open[open.length - 1].hit = true;
      }
      if (e.ret && open.length && m.frames.length === open[open.length - 1].depth) {
        const a = open.pop(); a.pa = m.stack[m.stack.length - 1] >>> 0; a.fault = nfaults() > a.f0; delete a.f0; delete a.depth;
        a.step = m.counters.steps; a.stats = { ...k.stats }; accesses.push(a); if (snapshots) tables.push(snap());
      }
    }
    if (m.status === 'suspended' && p.forking) {
      p.forking = false; const c = k.fork(p); k.events.push({ pid: p.pid, fork: c.pid });
      forks.push({ at: accesses.length, parent: p.pid, child: c.pid, after: snap() });
      m.resume(c.pid); c.m.resume(0); k.queue.push(c); continue;
    }
    k.queue.shift(); k.exit(p); exits.push({ at: accesses.length, pid: p.pid, after: snap() });
  }
  return { k, accesses, forks, tables, exits, result: k.result() };
}
module.exports = { trace };
