// lib/os7.js — OS-7 "Monolingual": processes written in one small safe language, compiled by the kernel's own
// compiler into ONE WebAssembly module with ONE linear memory, and kept apart only by what that compiler emits: each
// process reaches memory through its own arrays, and every array access is bounds-checked. Messages between
// processes are calls to kernel functions compiled into the same module. Chapter 13 builds it, and compares it with
// an instance per process: OS-1's isolation by the engine (Chapter 3) with OS-4's messages through the host
// (Chapter 8), every message a crossing.
//
//   const { compile, Monolingual } = require('book:lib/os7');
//   const k = new Monolingual(src, { arrangement: 'one' | 'many', bug: null | 'signed', checks: true });
//   k.run(['gen', 'sum']) → { output, counters: { steps, crossings }, failures }    // run each process to completion
//   k.restart('logger')                                                          // clear its region, as after a crash
//   tcb(arrangement) → [{ part, lines }]                                         // the code isolation depends on
//
// The language: process NAME { declarations statements }. var x = n; array a[n] (= { n, … })?; x = e; a[e] = e;
// while (e) { … } if (e) { … } else { … } send(NAME, e); print(e); putc(e). Expressions: numbers, variables, a[e],
// recv(), pending(), + - * / % < <= > >= == != && || ! and parentheses. Integers are 32-bit and signed. There are
// no pointers, no casts and no way to name memory except through a process's own arrays.
//
// Memory, in both arrangements: the kernel's message queues at 0…8191 (one queue of 254 messages per process,
// 1024 bytes apart, from 64); process p's arrays in its region at 8192 + 4096·p … +4095.
const { wat } = require('book:lib/wat');
const { decode, validate, Machine } = require('book:lib/machine');

const KERNEL = 8192, REGION = 4096, QBASE = 64, QSIZE = 1024, QSLOTS = 254;
const regionOf = (pid) => KERNEL + REGION * pid;

/* compiler: begin */
// ---- reading: tokens, then a tree per process ----
function parse(src) {
  const toks = []; const re = /\s*(?:\/\/[^\n]*|(\d+|[A-Za-z_]\w*|==|!=|<=|>=|&&|\|\||[{}()[\];,=<>+\-*/%!]))/y;
  let at = 0;
  while (at < src.length) {
    re.lastIndex = at; const m = re.exec(src);
    if (!m || re.lastIndex === at) { if (src.slice(at).trim()) throw new SyntaxError(`cannot read "${src.slice(at, at + 20)}"`); break; }
    if (m[1]) toks.push(m[1]); at = re.lastIndex;
  }
  let k = 0;
  const peek = () => toks[k], next = () => toks[k++], take = (t) => { if (toks[k] !== t) throw new SyntaxError(`expected ${t} at "${toks.slice(k, k + 4).join(' ')}"`); k++; };
  const name = () => { const t = next(); if (!/^[A-Za-z_]\w*$/.test(t)) throw new SyntaxError(`expected a name, got ${t}`); return t; };
  const num = () => { let s = 1; if (peek() === '-') { k++; s = -1; } const t = next(); if (!/^\d+$/.test(t)) throw new SyntaxError(`expected a number, got ${t}`); return s * Number(t); };
  const BIN = [['||'], ['&&'], ['==', '!='], ['<', '<=', '>', '>='], ['+', '-'], ['*', '/', '%']];
  const procs = [];
  while (k < toks.length) {
    take('process'); const p = { name: name(), vars: [], arrays: [], body: [] }; take('{');
    while (peek() === 'var' || peek() === 'array') {
      if (next() === 'var') { const n = name(); take('='); p.vars.push({ name: n, init: num() }); take(';'); }
      else { const n = name(); take('['); const len = num(); take(']'); let init = null; if (peek() === '=') { k++; take('{'); init = [num()]; while (peek() === ',') { k++; init.push(num()); } take('}'); } take(';'); p.arrays.push({ name: n, len, init }); }
    }
    while (peek() !== '}') p.body.push(stmt());
    take('}'); procs.push(p);
  }
  function block() { take('{'); const b = []; while (peek() !== '}') b.push(stmt()); take('}'); return b; }
  function stmt() {
    const t = next();
    if (t === 'while') { take('('); const c = expr(); take(')'); return { k: 'while', c, body: block() }; }
    if (t === 'if') { take('('); const c = expr(); take(')'); const then = block(); let els = []; if (peek() === 'else') { k++; els = block(); } return { k: 'if', c, then, els }; }
    if (t === 'send') { take('('); const to = name(); take(','); const e = expr(); take(')'); take(';'); return { k: 'send', to, e }; }
    if (t === 'print' || t === 'putc') { take('('); const e = expr(); take(')'); take(';'); return { k: t, e }; }
    if (peek() === '[') { k++; const i = expr(); take(']'); take('='); const e = expr(); take(';'); return { k: 'store', a: t, i, e }; }
    take('='); const e = expr(); take(';'); return { k: 'set', v: t, e };
  }
  function expr(level = 0) {
    if (level === BIN.length) return unary();
    let a = expr(level + 1);
    while (BIN[level].includes(peek())) { const op = next(); a = { k: 'bin', op, a, b: expr(level + 1) }; }
    return a;
  }
  function unary() {
    if (peek() === '!') { k++; return { k: 'not', a: unary() }; }
    if (peek() === '-') { k++; return { k: 'bin', op: '-', a: { k: 'num', n: 0 }, b: unary() }; }
    const t = next();
    if (t === '(') { const e = expr(); take(')'); return e; }
    if (/^\d+$/.test(t)) return { k: 'num', n: Number(t) | 0 };
    if (t === 'recv' || t === 'pending') { take('('); take(')'); return { k: t }; }
    if (peek() === '[') { k++; const i = expr(); take(']'); return { k: 'load', a: t, i }; }
    return { k: 'var', v: t };
  }
  return procs;
}

// ---- checking: every name is declared in its own process; this is what keeps a process to its own memory ----
function check(procs) {
  const names = new Set(procs.map((p) => p.name));
  for (const p of procs) {
    const vars = new Set(p.vars.map((v) => v.name)), arrays = new Map(p.arrays.map((a) => [a.name, a]));
    const e = (x) => { if (x.k === 'var' && !vars.has(x.v)) throw new TypeError(`${p.name}: ${x.v} is not a variable of ${p.name}`); if (x.k === 'load' && !arrays.has(x.a)) throw new TypeError(`${p.name}: ${x.a} is not an array of ${p.name}`); for (const c of [x.a, x.b, x.i]) if (c && typeof c === 'object') e(c); };
    const s = (x) => {
      if (x.k === 'set' && !vars.has(x.v)) throw new TypeError(`${p.name}: ${x.v} is not a variable of ${p.name}`);
      if (x.k === 'store' && !arrays.has(x.a)) throw new TypeError(`${p.name}: ${x.a} is not an array of ${p.name}`);
      if (x.k === 'send' && !names.has(x.to)) throw new TypeError(`${p.name}: no process called ${x.to}`);
      for (const c of [x.c, x.e, x.i]) if (c) e(c);
      for (const b of [x.body, x.then, x.els]) if (b) b.forEach(s);
    };
    p.body.forEach(s);
    let off = 0; for (const a of p.arrays) { a.offset = off; off += 4 * a.len; }
    if (off > REGION) throw new RangeError(`${p.name}: its arrays need ${off} bytes; a region has ${REGION}`);
  }
  return procs;
}

// ---- generating WebAssembly: one function per process ----
const OPS = { '+': 'i32.add', '-': 'i32.sub', '*': 'i32.mul', '/': 'i32.div_s', '%': 'i32.rem_s', '<': 'i32.lt_s', '<=': 'i32.le_s', '>': 'i32.gt_s', '>=': 'i32.ge_s', '==': 'i32.eq', '!=': 'i32.ne' };
// `checks`: emit a bounds check before every array access (OS-7 depends on it; an instance per process does not).
// `bug: 'signed'`: the check compares signed, so a negative index passes; the bug of §13.6.
function gen(p, pid, procs, { arrangement, checks = true, bug = null }) {
  const out = [], arrays = new Map(p.arrays.map((a) => [a.name, a])), pidOf = (n) => procs.findIndex((q) => q.name === n);
  const emit = (...l) => out.push(...l);
  const bounds = (a) => {   // the index is on the stack; leave the address of the element: region + offset + 4·index
    emit('local.tee $ix');
    if (checks) emit(`i32.const ${a.len}`, bug === 'signed' ? 'i32.lt_s' : 'i32.lt_u', 'i32.eqz', 'if', 'unreachable', 'end', 'local.get $ix');
    emit('i32.const 2', 'i32.shl', `i32.const ${regionOf(pid) + a.offset}`, 'i32.add');
  };
  const call = (f) => emit(arrangement === 'one' ? `call $k_${f}` : `call $${f}`);
  function e(x) {
    switch (x.k) {
      case 'num': emit(`i32.const ${x.n}`); break;
      case 'var': emit(`local.get $${x.v}`); break;
      case 'load': { const a = arrays.get(x.a); e(x.i); bounds(a); emit('i32.load'); break; }
      case 'recv': if (arrangement === 'one') emit(`i32.const ${pid}`); call('recv'); break;
      case 'pending': if (arrangement === 'one') emit(`i32.const ${pid}`); call('pending'); break;
      case 'not': e(x.a); emit('i32.eqz'); break;
      case 'bin':
        if (x.op === '&&' || x.op === '||') { e(x.a); emit('i32.const 0', 'i32.ne'); e(x.b); emit('i32.const 0', 'i32.ne', x.op === '&&' ? 'i32.and' : 'i32.or'); }
        else { e(x.a); e(x.b); emit(OPS[x.op]); }
        break;
    }
  }
  function s(x) {
    switch (x.k) {
      case 'set': e(x.e); emit(`local.set $${x.v}`); break;
      case 'store': { const a = arrays.get(x.a); e(x.i); bounds(a); e(x.e); emit('i32.store'); break; }
      case 'send': emit(`i32.const ${pidOf(x.to)}`); e(x.e); call('send'); break;
      case 'print': e(x.e); emit('call $print'); break;
      case 'putc': e(x.e); emit('call $putc'); break;
      case 'while': emit('block', 'loop'); e(x.c); emit('i32.eqz', 'br_if 1'); x.body.forEach(s); emit('br 0', 'end', 'end'); break;
      case 'if': e(x.c); emit('if'); x.then.forEach(s); if (x.els.length) { emit('else'); x.els.forEach(s); } emit('end'); break;
    }
  }
  for (const v of p.vars) if (v.init) emit(`i32.const ${v.init}`, `local.set $${v.name}`);
  p.body.forEach(s);
  const locals = [...p.vars.map((v) => `(local $${v.name} i32)`), '(local $ix i32)'].join(' ');
  // indent the structured instructions so that the listing reads as the book's WAT does
  let depth = 2; const body = out.map((l) => { if (l === 'end' || l === 'else') depth--; const r = '  '.repeat(depth) + l; if (['block', 'loop', 'if', 'else'].includes(l)) depth++; return r; });
  return `  (func $p_${p.name} (export "${p.name}") ${locals}\n${body.join('\n')})`;
}
const dataFor = (p, pid) => p.arrays.filter((a) => a.init).map((a) => `  (data (i32.const ${regionOf(pid) + a.offset}) "${a.init.map((n) => { const b = new Uint8Array(new Int32Array([n]).buffer); return [...b].map((x) => '\\' + x.toString(16).padStart(2, '0')).join(''); }).join('')}")`);
// print(n): decimal digits through putc, part of the compiled code
const PRINT = `  (func $print (param $n i32)
    local.get $n
    i32.const 0
    i32.lt_s
    if
      i32.const 45
      call $putc
      i32.const 0
      local.get $n
      i32.sub
      local.set $n
    end
    local.get $n
    i32.const 10
    i32.ge_u
    if
      local.get $n
      i32.const 10
      i32.div_u
      call $print
    end
    local.get $n
    i32.const 10
    i32.rem_u
    i32.const 48
    i32.add
    call $putc)`;
/* compiler: end */

/* kernel (one module): begin */
// The kernel's message queues, compiled into the module with the processes: send and recv are ordinary calls.
const KFUNCS = `  (func $k_send (param $p i32) (param $v i32) (local $q i32) (local $t i32)
    local.get $p
    i32.const ${QSIZE}
    i32.mul
    i32.const ${QBASE}
    i32.add
    local.tee $q
    i32.load offset=4
    local.tee $t
    local.get $q
    i32.load
    i32.sub
    i32.const ${QSLOTS}
    i32.ge_u
    if
      return
    end
    local.get $q
    local.get $t
    i32.const ${QSLOTS}
    i32.rem_u
    i32.const 2
    i32.shl
    i32.add
    local.get $v
    i32.store offset=8
    local.get $q
    local.get $t
    i32.const 1
    i32.add
    i32.store offset=4)
  (func $k_recv (param $p i32) (result i32) (local $q i32) (local $h i32)
    local.get $p
    i32.const ${QSIZE}
    i32.mul
    i32.const ${QBASE}
    i32.add
    local.tee $q
    i32.load
    local.tee $h
    local.get $q
    i32.load offset=4
    i32.eq
    if
      i32.const 0
      return
    end
    local.get $q
    local.get $h
    i32.const 1
    i32.add
    i32.store
    local.get $q
    local.get $h
    i32.const ${QSLOTS}
    i32.rem_u
    i32.const 2
    i32.shl
    i32.add
    i32.load offset=8)
  (func $k_pending (param $p i32) (result i32) (local $q i32)
    local.get $p
    i32.const ${QSIZE}
    i32.mul
    i32.const ${QBASE}
    i32.add
    local.tee $q
    i32.load offset=4
    local.get $q
    i32.load
    i32.sub)`;
/* kernel (one module): end */

// The whole system's module (OS-7), or one module per process (an instance per process).
function compile(src, { arrangement = 'one', checks = true, bug = null } = {}) {
  const procs = check(parse(src));
  if (arrangement === 'one') {
    const text = `(module\n  (import "os" "putc" (func $putc (param i32)))\n  (memory 1)\n${procs.flatMap(dataFor).join('\n')}\n${KFUNCS}\n${PRINT}\n${procs.map((p, i) => gen(p, i, procs, { arrangement, checks, bug })).join('\n')})`;
    return { procs, modules: [{ names: procs.map((p) => p.name), text }] };
  }
  return { procs, modules: procs.map((p, i) => ({ names: [p.name], text: `(module\n  (import "os" "putc" (func $putc (param i32)))\n  (import "k" "send" (func $send (param i32 i32)))\n  (import "k" "recv" (func $recv (result i32)))\n  (import "k" "pending" (func $pending (result i32)))\n  (memory 1)\n${dataFor(p, i).join('\n')}\n${PRINT}\n${gen(p, i, procs, { arrangement, checks, bug })})` })) };
}

/* kernel (host): begin */
class Monolingual {
  constructor(src, { arrangement = 'one', checks = arrangement === 'one', bug = null, fuel = 1e7, engine = 'machine' } = {}) {
    this.arrangement = arrangement; this.engine = engine;
    const c = compile(src, { arrangement, checks, bug });
    this.procs = c.procs; this.out = []; this.queues = this.procs.map(() => []); this.failures = []; this.native = { crossings: 0 };
    const putc = (ch) => { this.out.push(ch & 255); };
    this.instances = c.modules.map((m, i) => {
      const bytes = wat(m.text), mod = decode(bytes), v = validate(mod);
      if (!v.ok) throw new Error(`the compiler produced an invalid module: ${v.error}`);
      const pid = arrangement === 'one' ? null : i;
      const k = { send: (to, x) => { const q = this.queues[to]; if (q.length < QSLOTS) q.push(x | 0); }, recv: () => (this.queues[pid].length ? this.queues[pid].shift() : 0), pending: () => this.queues[pid].length };
      const imports = { os: { putc }, k };
      let inst;
      if (engine === 'native') {
        const wrap = (o) => Object.fromEntries(Object.entries(o).map(([n, f]) => [n, (...a) => { this.native.crossings++; return f(...a); }]));
        inst = { native: new WebAssembly.Instance(new WebAssembly.Module(bytes), { os: wrap({ putc }), k: wrap(k) }), bytes, text: m.text, names: m.names };
      } else inst = { m: new Machine(mod, imports, { fuel }), bytes, text: m.text, names: m.names, mod };
      return inst;
    });
  }
  instanceOf(name) { return this.instances.find((x) => x.names.includes(name)); }
  // Run each process in the schedule to completion, in order. A process that traps is reported and the others go on.
  run(schedule = this.procs.map((p) => p.name), { trace = false } = {}) {
    if (trace && !this.events) this.events = [];
    for (const name of schedule) {
      const inst = this.instanceOf(name);
      if (this.engine === 'native') { this.native.crossings++; try { inst.native.exports[name](); } catch (e) { if (e instanceof WebAssembly.RuntimeError) this.failures.push({ name, error: e.message }); else throw e; } continue; }
      const m = inst.m; m.stack.length = 0;
      m.call(name);
      while (m.running) { const e = m.step(); if (trace) this.events.push({ proc: name, func: inst.mod.funcName(e.func), pc: e.pc, op: e.op, mem: e.mem, crossing: e.crossing && e.crossing.name, trap: e.trap, steps: this.result().counters.steps, crossings: this.result().counters.crossings, out: this.out.length }); }
      if (m.status === 'trapped') { this.failures.push({ name, error: m.trapped.message }); m.frames.length = 0; m.status = 'idle'; }
    }
    return this.result();
  }
  // A restart: the process's region goes back to its initial contents, as if the process had been loaded afresh.
  restart(name) {
    const pid = this.procs.findIndex((p) => p.name === name), inst = this.instanceOf(name), p = this.procs[pid];
    const mem = this.engine === 'native' ? new Uint8Array(inst.native.exports.memory ? inst.native.exports.memory.buffer : []) : inst.m.memory;
    if (!mem.length) throw new Error('restart: no memory to clear');
    mem.fill(0, regionOf(pid), regionOf(pid) + REGION);
    const dv = new DataView(mem.buffer, mem.byteOffset, mem.byteLength);
    for (const a of p.arrays) if (a.init) a.init.forEach((n, i) => dv.setInt32(regionOf(pid) + a.offset + 4 * i, n, true));
  }
  memoryOf(name) { const inst = this.instanceOf(name); return inst.m.memory; }
  result() {
    const counters = this.engine === 'native' ? { steps: null, crossings: this.native.crossings } : this.instances.reduce((c, x) => ({ steps: c.steps + x.m.counters.steps, crossings: c.crossings + x.m.counters.crossings }), { steps: 0, crossings: 0 });
    return { output: String.fromCharCode(...this.out), counters, failures: this.failures.slice() };
  }
}
/* kernel (host): end */

// The trusted computing base of each arrangement, in lines of the book's own code: the parts whose bugs could let
// one process reach another's memory. Measured from the source files themselves.
function tcb(arrangement, files) {
  const lines = (s) => s.split('\n').filter((l) => l.trim() && !l.trim().startsWith('//')).length;
  const section = (src, name) => { const a = src.indexOf(`/* ${name}: begin */`), b = src.indexOf(`/* ${name}: end */`); return lines(src.slice(a, b)) - 1; };
  const { machine, wat: watSrc, os7 } = files;
  const parts = [{ part: 'the engine: decode, validate, run (lib/machine.js)', lines: lines(machine) }, { part: 'the kernel in the host (lib/os7.js, Monolingual)', lines: section(os7, 'kernel (host)') }];
  if (arrangement === 'one') parts.push({ part: 'the kernel compiled into the module (send, recv, pending)', lines: section(os7, 'kernel (one module)') },
    { part: 'the compiler: parse, check, generate (lib/os7.js)', lines: section(os7, 'compiler') }, { part: 'the assembler it emits text for (lib/wat.js)', lines: lines(watSrc) });
  return parts;
}

module.exports = { parse, check, compile, Monolingual, tcb, regionOf, KERNEL, REGION, QBASE, QSIZE };
