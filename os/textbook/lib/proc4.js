// lib/proc4.js — Chapter 4's process layer: a kernel that keeps a process table and gives every process its own
// isolation domain and its own thread of control. Later chapters' kernels copy it.
//
//   const { Proc4 } = require('book:lib/proc4');
//   const k = new Proc4({ programs: { parent: src, child: src }, input: '', layout: 'instance' });
//   k.run('parent') → { output, table, log, counters }
//   counters: spawns, steps, crossings, bytesCopied (copy-in of names, Chapter 3's unit), dataBytes (data segments
//   written into new processes), bytesAllocated, peakBytes
//
// The system calls, as imports (errors are negative, in Linux's numbering):
//   proc.spawn(ptr, len) → pid      create a process running the program whose name is the len bytes at ptr;
//                                    −14 EFAULT if the name is outside the caller's memory, −2 ENOENT if there is no
//                                    such program, −12 ENOMEM if the kernel has no memory left for it
//   proc.wait(pid) → status          wait for a child to end and collect its exit status (0–255); −22 EINVAL if pid
//                                    is not a child of the caller that is still to be collected
//   proc.exit(status)               end the calling process now
//   proc.getpid() → pid
//   os.putc, os.getc                 the console of OS-0, one for all processes
//
// Policy: no process is interrupted. A spawned child is 'ready' and runs only when its parent waits for it (inside the
// parent's call of wait) or, if nobody waits, after its parent has ended. A process that has ended is a 'zombie' until
// its parent collects its status; its memory is freed at once. A process that traps or runs out of fuel ends with
// status 255.
//
// Two layouts. 'instance': each process is its own instance with its own linear memory (the module's minimum pages,
// taken from a budget of `pages`). 'region': all processes share one linear memory of `pages` pages, cut into
// regions of `region` bytes plus a `guard` gap; each program is rewritten by lib/sfi.js (mode `sfi`) so that its
// addresses are relative to its region (§4.6). Tracing: onStep(process, event) after every step on the teaching
// machine; snap: n keeps the first n bytes of the shared memory with every logged event (region layout). Engines: 'machine' (the teaching machine) or 'native' (the host's
// engine; instance layout only; exit unwinds the guest with a JavaScript exception).
const { wat } = require('book:lib/wat');
const { decode, validate, Machine, PAGE } = require('book:lib/machine');
const { sfi } = require('book:lib/sfi');
const { makeConsole } = require('book:lib/os0');

const ENOENT = -2, ENOMEM = -12, EFAULT = -14, EINVAL = -22;
class Exit { constructor(status) { this.status = status; } }

class Proc4 {
  constructor({ programs, input = '', fuel = 100000, layout = 'instance', sfi: mode = layout === 'region' ? 'check' : null,
    region = 256, guard = 16, pages = 16, engine = 'machine', onStep = null, snap = 0 } = {}) {
    if (layout === 'region' && engine !== 'machine') throw new Error('proc4: the region layout runs on the teaching machine only');
    Object.assign(this, { sources: programs, fuel, layout, mode, region, guard, pages, engine, onStep, snap });
    this.con = makeConsole(input); this.progs = {}; this.table = new Map(); this.nextPid = 1; this.log = []; this.clock = 0; this.sched = [];
    this.counters = { spawns: 0, steps: 0, crossings: 0, bytesCopied: 0, dataBytes: 0, bytesAllocated: 0, peakBytes: 0 };
    this.inUse = 0;                                                        // bytes of process memory now allocated
    if (layout === 'region') { this.shared = new Uint8Array(pages * PAGE); this.stride = region + guard; this.free = [...Array(Math.floor(this.shared.length / this.stride)).keys()].reverse(); }
  }
  // a program, prepared once and shared by every process that runs it (the module is decoded and checked once)
  program(name) {
    if (name in this.progs) return this.progs[name];
    const src = this.sources[name];
    if (src === undefined) return (this.progs[name] = null);
    const r = this.mode ? sfi(src, { mode: this.mode, region: this.layout === 'region' ? this.region : null }) : { src, data: [] };
    const bytes = wat(r.src), mod = decode(bytes), v = validate(mod);
    if (!v.ok) throw new Error(`proc4: ${name} does not validate: ${v.error}`);
    const native = this.engine === 'native' ? new WebAssembly.Module(bytes) : null;
    return (this.progs[name] = { name, bytes, mod, native, data: r.data, baseGlobal: r.baseGlobal,
      size: this.layout === 'region' ? this.stride : (mod.memory ? mod.memory.min : 0) * PAGE });
  }
  event(kind, p, text) {
    const rows = [...this.table.values()].map(({ pid, ppid, name, state, status, steps }) => ({ pid, ppid, name, state, status, steps }));
    this.log.push({ clock: this.clock, kind, pid: p ? p.pid : 0, text, rows, out: this.con.out.length, inUse: this.inUse,
      mem: this.snap && this.shared ? this.shared.slice(0, this.snap) : null });
  }
  // create a process; returns it, or a negative error
  spawn(name, ppid) {
    const prog = this.program(name);
    if (!prog) return ENOENT;
    let base = 0;
    if (this.layout === 'region') {
      if (!this.free.length) return ENOMEM;
      for (const d of prog.data) if (d.offset + d.bytes.length > this.region) return EINVAL;
      base = this.free.pop() * this.stride;
    } else if (this.inUse + prog.size > this.pages * PAGE) return ENOMEM;
    const p = { pid: this.nextPid++, ppid, name, state: 'ready', status: null, reason: '', steps: 0, crossings: 0, base, prog };
    const imports = this.imports(p);
    if (this.engine === 'native') {
      const wrap = {}; for (const [mn, fns] of Object.entries(imports)) { wrap[mn] = {}; for (const [k, f] of Object.entries(fns)) wrap[mn][k] = (...a) => { p.crossings++; return f(...a); }; }
      p.inst = new WebAssembly.Instance(prog.native, wrap); p.memory = () => new Uint8Array(p.inst.exports.memory ? p.inst.exports.memory.buffer : 0);
    } else {
      p.m = new Machine(prog.mod, imports, { fuel: this.fuel });
      if (this.layout === 'region') {
        this.shared.fill(0, base, base + this.stride);
        for (const d of prog.data) this.shared.set(d.bytes, base + d.offset);
        p.m.memory = this.shared; p.m.globals[prog.baseGlobal] = base;
      }
    }
    // the data segments the kernel writes into the new memory: not bytes copied, which Chapter 3 counts only for
    // copy-in and copy-out during a system call, but part of what a spawn costs, so counted on their own
    this.counters.dataBytes += (this.layout === 'region' ? prog.data : prog.mod.datas).reduce((s, d) => s + d.bytes.length, 0);
    this.counters.bytesAllocated += prog.size; this.inUse += prog.size; this.counters.peakBytes = Math.max(this.counters.peakBytes, this.inUse);
    this.counters.spawns++;
    this.table.set(p.pid, p);
    this.event('spawn', p, `${ppid ? 'pid ' + ppid : 'the kernel'} spawns pid ${p.pid} (${name})`);
    return p;
  }
  // the caller's sandbox: where its address 0 is in the memory it uses, and how many bytes it may name
  view(p) {
    if (this.layout === 'region') return { mem: this.shared, base: p.base, size: this.region };
    const mem = p.m ? p.m.memory : p.memory(); return { mem, base: 0, size: mem.length };
  }
  imports(p) {
    const k = this;
    return {
      os: { putc: (c) => { k.con.putc(c); }, getc: () => k.con.getc() },
      proc: {
        getpid: () => p.pid,
        spawn(ptr, len) {
          const { mem, base, size } = k.view(p);
          if (ptr >>> 0 > size || len >>> 0 > size - (ptr >>> 0)) return EFAULT;   // copy-in: the name must be in the caller's sandbox
          const name = String.fromCharCode(...mem.subarray(base + ptr, base + ptr + len)); k.counters.bytesCopied += len;
          const c = k.spawn(name, p.pid);
          return typeof c === 'number' ? c : c.pid;
        },
        wait(pid) {
          const c = k.table.get(pid);
          if (!c || c.ppid !== p.pid || c.state === 'reaped') return EINVAL;
          if (c.state === 'ready') { p.state = 'waiting'; k.event('wait', p, `pid ${p.pid} waits for pid ${pid}, which runs now`); k.runProcess(c); p.state = 'running'; }
          c.state = 'reaped'; k.event('reap', p, `pid ${p.pid} collects pid ${pid}: status ${c.status}`);
          return c.status;
        },
        exit(status) {
          if (k.engine === 'native') throw new Exit(status & 255);
          p.m.exit(status & 255);
        },
      },
    };
  }
  // run a ready process until it ends; a child it waits for runs inside its call of wait
  runProcess(p) {
    p.state = 'running'; this.event('run', p, `pid ${p.pid} (${p.name}) starts`);
    if (this.engine === 'native') {
      p.crossings++;
      try { p.inst.exports._start(); p.status = 0; }
      catch (e) { if (e instanceof Exit) p.status = e.status; else if (e instanceof WebAssembly.RuntimeError) { p.status = 255; p.reason = e.message; } else throw e; }
    } else {
      const m = p.m; m.call('_start');
      while (m.running) { const e = m.step(); this.clock++; p.steps++; this.sched.push(p.pid); if (this.onStep) this.onStep(p, e); }
      p.crossings = m.counters.crossings;
      if (m.status === 'done') p.status = 0;
      else if (m.status === 'exited') p.status = m.result;
      else { p.status = 255; p.reason = m.status === 'trapped' ? m.trapped.message : m.status; }
      this.counters.steps += m.counters.steps;
    }
    this.counters.crossings += p.crossings;
    this.inUse -= p.prog.size; if (this.layout === 'region') this.free.push(p.base / this.stride);
    const parent = this.table.get(p.ppid);
    p.state = parent && (parent.state === 'running' || parent.state === 'waiting' || parent.state === 'ready') ? 'zombie' : 'reaped';
    this.event('exit', p, `pid ${p.pid} ends with status ${p.status}${p.reason ? ' (' + p.reason + ')' : ''}${p.state === 'reaped' ? '; no parent waits, the kernel collects it' : ''}`);
  }
  // spawn the first process, run it, then every process left ready (orphans), in pid order
  run(name) {
    const first = this.spawn(name, 0);
    if (typeof first === 'number') throw new Error(`proc4: cannot spawn ${name}: ${first}`);
    this.runProcess(first);
    for (let more = true; more;) {
      more = false;
      for (const p of this.table.values()) if (p.state === 'ready') { this.runProcess(p); more = true; break; }
    }
    for (const p of this.table.values()) if (p.state === 'zombie') { p.state = 'reaped'; }
    this.event('end', null, 'every process has ended');
    return { output: this.con.text(), table: [...this.table.values()], log: this.log, counters: this.counters, sched: this.sched };
  }
}

module.exports = { Proc4, ENOENT, ENOMEM, EFAULT, EINVAL };
