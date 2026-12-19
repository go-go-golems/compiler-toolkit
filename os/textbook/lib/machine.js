// lib/machine.js — the book's teaching machine: decode a binary module, validate it, and run it one instruction at
// a time. It implements the same i32 subset as lib/wat.js. Every program in Part I runs both here and on the host's
// own WebAssembly engine, and the check scripts require the two to agree.
//
//   const { decode, validate, Machine } = require('book:lib/machine');
//   const mod = decode(bytes);                       // sections, functions with their instructions and byte offsets
//   const v = validate(mod);                         // { ok, error, func, pc, trace } — trace: the type stack per instruction
//   const m = new Machine(mod, { os: { putc: (c) => … } });
//   m.call('_start'); while (m.running) m.step();    // or m.run(limit)
//   m.counters                                       // { steps, crossings }: the book's cost model (Preface)
//
// Three facilities for later chapters (5, 6, 18, 20): a host function may return Machine.SUSPEND to suspend the guest
// at the call (status 'suspended'; m.resume(value) continues it); a run stopped by fuel can be given more
// (m.refuel(n)); and m.snapshot() returns plain data — memory, globals, stack, frames, counters — from which
// Machine.restore(mod, imports, snap) rebuilds an identical machine, in this page or after a round trip through JSON.

const NAMES = {}; const OPS = require('book:lib/wat').OPS; for (const k in OPS) NAMES[OPS[k]] = k;
const BIN = { 'i32.add': (a, b) => (a + b) | 0, 'i32.sub': (a, b) => (a - b) | 0, 'i32.mul': (a, b) => Math.imul(a, b),
  'i32.and': (a, b) => a & b, 'i32.or': (a, b) => a | b, 'i32.xor': (a, b) => a ^ b, 'i32.shl': (a, b) => a << (b & 31),
  'i32.shr_s': (a, b) => a >> (b & 31), 'i32.shr_u': (a, b) => (a >>> (b & 31)) | 0,
  'i32.rotl': (a, b) => ((a << (b & 31)) | (a >>> ((32 - b) & 31))) | 0, 'i32.rotr': (a, b) => ((a >>> (b & 31)) | (a << ((32 - b) & 31))) | 0,
  'i32.eq': (a, b) => +(a === b), 'i32.ne': (a, b) => +(a !== b), 'i32.lt_s': (a, b) => +(a < b), 'i32.lt_u': (a, b) => +((a >>> 0) < (b >>> 0)),
  'i32.gt_s': (a, b) => +(a > b), 'i32.gt_u': (a, b) => +((a >>> 0) > (b >>> 0)), 'i32.le_s': (a, b) => +(a <= b), 'i32.le_u': (a, b) => +((a >>> 0) <= (b >>> 0)),
  'i32.ge_s': (a, b) => +(a >= b), 'i32.ge_u': (a, b) => +((a >>> 0) >= (b >>> 0)),
  'i32.div_s': (a, b) => { if (b === 0) throw new Trap('integer divide by zero'); if (a === -2147483648 && b === -1) throw new Trap('integer overflow'); return (a / b) | 0; },
  'i32.div_u': (a, b) => { if (b === 0) throw new Trap('integer divide by zero'); return ((a >>> 0) / (b >>> 0)) | 0; },
  'i32.rem_s': (a, b) => { if (b === 0) throw new Trap('integer divide by zero'); return (a % b) | 0; },
  'i32.rem_u': (a, b) => { if (b === 0) throw new Trap('integer divide by zero'); return ((a >>> 0) % (b >>> 0)) | 0; } };
const UN = { 'i32.eqz': (a) => +(a === 0), 'i32.clz': (a) => Math.clz32(a), 'i32.ctz': (a) => (a === 0 ? 32 : 31 - Math.clz32(a & -a)), 'i32.popcnt': (a) => { let n = 0; for (let x = a >>> 0; x; x &= x - 1) n++; return n; } };
const LOAD = { 'i32.load': [4, false], 'i32.load8_s': [1, true], 'i32.load8_u': [1, false], 'i32.load16_s': [2, true], 'i32.load16_u': [2, false] };
const STORE = { 'i32.store': 4, 'i32.store8': 1, 'i32.store16': 2 };
const PAGE = 65536;

class Trap extends Error { constructor(msg) { super(msg); this.name = 'Trap'; } }
class DecodeError extends Error { constructor(msg, at) { super(`${msg} (byte 0x${(at ?? 0).toString(16)})`); this.name = 'DecodeError'; this.at = at; } }

/* ---------- decoding ---------- */
function decode(bytes) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let p = 0;
  const u8 = () => { if (p >= bytes.length) throw new DecodeError('unexpected end', p); return bytes[p++]; };
  const uleb = () => { let r = 0, s = 0, b; do { b = u8(); r |= (b & 0x7f) << s; s += 7; } while (b & 0x80 && s < 35); return r >>> 0; };
  const sleb = () => { let r = 0, s = 0, b; do { b = u8(); r |= (b & 0x7f) << s; s += 7; } while (b & 0x80 && s < 35); if (s < 32 && (b & 0x40)) r |= -1 << s; return r | 0; };
  const str = () => { const n = uleb(); const s = new TextDecoder().decode(bytes.subarray(p, p + n)); p += n; return s; };
  const valtype = () => { const t = u8(); if (t !== 0x7f) throw new DecodeError(`value type 0x${t.toString(16)} is outside the book's subset`, p - 1); return 'i32'; };
  if (bytes.length < 8 || bytes[0] !== 0 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) throw new DecodeError('not a WebAssembly module (magic number)', 0);
  if (bytes[4] !== 1 || bytes[5] || bytes[6] || bytes[7]) throw new DecodeError('unknown binary version', 4);
  p = 8;
  const mod = { types: [], imports: [], funcs: [], memory: null, globals: [], exports: [], start: null, datas: [], sections: [], bytes };
  const constExpr = () => { const op = u8(); if (op !== 0x41) throw new DecodeError('constant expression must be i32.const', p - 1); const v = sleb(); if (u8() !== 0x0b) throw new DecodeError('constant expression must end', p - 1); return v; };
  let declared = [];
  while (p < bytes.length) {
    const sstart = p, id = u8(), size = uleb(), bodyAt = p, end = p + size;
    mod.sections.push({ id, start: sstart, bodyAt, end });
    if (id === 1) for (let n = uleb(); n--;) { if (u8() !== 0x60) throw new DecodeError('function type expected', p - 1); const params = []; for (let k = uleb(); k--;) params.push(valtype()); const results = []; for (let k = uleb(); k--;) results.push(valtype()); mod.types.push({ params, results }); }
    else if (id === 2) for (let n = uleb(); n--;) { const module = str(), name = str(), kind = u8(); if (kind !== 0) throw new DecodeError('only function imports are in the subset', p - 1); mod.imports.push({ module, name, type: uleb() }); }
    else if (id === 3) for (let n = uleb(); n--;) declared.push(uleb());
    else if (id === 5) { const n = uleb(); if (n !== 1) throw new DecodeError('one memory', p); const flag = u8(); const min = uleb(); const max = flag & 1 ? uleb() : undefined; mod.memory = { min, max }; }
    else if (id === 6) for (let n = uleb(); n--;) { valtype(); const mut = !!u8(); mod.globals.push({ mut, init: constExpr() }); }
    else if (id === 7) for (let n = uleb(); n--;) { const name = str(), kind = ['func', 'table', 'memory', 'global'][u8()]; mod.exports.push({ name, kind, index: uleb() }); }
    else if (id === 8) mod.start = uleb();
    else if (id === 10) {
      const n = uleb(); if (n !== declared.length) throw new DecodeError('function and code section counts differ', p);
      for (let i = 0; i < n; i++) {
        const sz = uleb(), bstart = p, bend = p + sz;
        const locals = []; for (let k = uleb(); k--;) { const c = uleb(), t = valtype(); for (let j = 0; j < c; j++) locals.push(t); }
        const code = [];
        while (p < bend) {
          const at = p, op = u8(), nm = NAMES[op];
          if (!nm) throw new DecodeError(`opcode 0x${op.toString(16)} is outside the book's subset`, at);
          const ins = { op: nm, at };
          if (nm === 'block' || nm === 'loop' || nm === 'if') { const bt = u8(); if (bt !== 0x40 && bt !== 0x7f) throw new DecodeError('block type', p - 1); ins.result = bt === 0x7f ? ['i32'] : []; }
          else if (nm === 'br' || nm === 'br_if' || nm === 'call' || nm.startsWith('local.') || nm.startsWith('global.')) ins.imm = uleb();
          else if (nm === 'i32.const') ins.imm = sleb();
          else if (nm in LOAD || nm in STORE) { ins.align = uleb(); ins.offset = uleb(); }
          else if (nm === 'memory.size' || nm === 'memory.grow') u8();
          ins.end = p; code.push(ins);
        }
        mod.funcs.push({ index: mod.imports.length + i, type: declared[i], locals, code, at: bstart, end: bend });
      }
    } else if (id === 11) for (let n = uleb(); n--;) { const flag = uleb(); if (flag !== 0) throw new DecodeError('active data segments only', p - 1); const offset = constExpr(); const len = uleb(); mod.datas.push({ offset, bytes: bytes.slice(p, p + len) }); p += len; }
    else if (id === 0) p = end; // a custom section: skipped
    else throw new DecodeError(`section ${id} is outside the book's subset`, bodyAt - 1);
    if (p !== end) throw new DecodeError('section size does not match its contents', p);
  }
  if (declared.length && !mod.funcs.length) throw new DecodeError('function section without code section', p);
  // structure: the matching else/end of every block, loop and if
  for (const f of mod.funcs) {
    const open = [];
    f.code.forEach((ins, i) => {
      if (ins.op === 'block' || ins.op === 'loop' || ins.op === 'if') open.push(i);
      else if (ins.op === 'else') { const o = open[open.length - 1]; if (o === undefined || f.code[o].op !== 'if') throw new DecodeError('else without if', ins.at); f.code[o].else = i; }
      else if (ins.op === 'end') { const o = open.pop(); if (o !== undefined) f.code[o].endAt = i; else if (i !== f.code.length - 1) throw new DecodeError('end without block', ins.at); }
    });
    if (open.length || !f.code.length || f.code[f.code.length - 1].op !== 'end') throw new DecodeError('function body must end with end', f.end);
  }
  mod.funcName = (i) => { const e = mod.exports.find((x) => x.kind === 'func' && x.index === i); if (i < mod.imports.length) return `${mod.imports[i].module}.${mod.imports[i].name}`; return e ? e.name : `f${i}`; };
  mod.typeOfFunc = (i) => mod.types[i < mod.imports.length ? mod.imports[i].type : mod.funcs[i - mod.imports.length].type];
  return mod;
}

/* ---------- validation: the algorithm of the specification's appendix, for the i32 subset ---------- */
// A value on the type stack is 'i32' or 'unknown' (below an unreachable, br or return the stack is polymorphic).
function validate(mod, opts = {}) {
  const trace = [];
  const fail = (error, func, pc) => ({ ok: false, error, func, pc, trace });
  const nf = mod.imports.length + mod.funcs.length;
  for (const im of mod.imports) if (!mod.types[im.type]) return fail(`import ${im.module}.${im.name} names type ${im.type}, which does not exist`);
  for (const f of mod.funcs) if (!mod.types[f.type]) return fail(`function ${f.index} names type ${f.type}, which does not exist`, f.index);
  const names = new Set();
  for (const e of mod.exports) {
    if (names.has(e.name)) return fail(`two exports are named "${e.name}"`); names.add(e.name);
    if (e.kind === 'func' && e.index >= nf) return fail(`export "${e.name}" names function ${e.index}, which does not exist`);
    if (e.kind === 'memory' && (!mod.memory || e.index !== 0)) return fail(`export "${e.name}" names a memory that does not exist`);
    if (e.kind === 'global' && e.index >= mod.globals.length) return fail(`export "${e.name}" names global ${e.index}, which does not exist`);
  }
  if (mod.start !== null) { if (mod.start >= nf) return fail(`the start function ${mod.start} does not exist`); const t = mod.typeOfFunc(mod.start); if (t.params.length || t.results.length) return fail('the start function must take and return nothing'); }
  if (mod.datas.length && !mod.memory) return fail('a data segment needs a memory');
  if (mod.memory && (mod.memory.min > 65536 || (mod.memory.max !== undefined && (mod.memory.max > 65536 || mod.memory.max < mod.memory.min)))) return fail('memory limits are out of range');
  for (const f of mod.funcs) {
    const ty = mod.types[f.type], locals = [...ty.params, ...f.locals];
    const vals = [], ctrls = [];
    const push = (t) => vals.push(t);
    const pop = (expect) => {
      const c = ctrls[ctrls.length - 1];
      if (vals.length === c.height) { if (c.unreachable) return 'unknown'; throw 'underflow'; }
      const t = vals.pop(); if (expect && t !== expect && t !== 'unknown') throw `type mismatch: expected ${expect}, found ${t}`; return t;
    };
    const pushCtrl = (op, end, at) => ctrls.push({ op, end, height: vals.length, unreachable: false, at });
    const popCtrl = () => { const c = ctrls[ctrls.length - 1]; for (let i = c.end.length - 1; i >= 0; i--) pop(c.end[i]); if (vals.length !== c.height) throw `type mismatch: ${c.op === 'func' ? 'the function' : c.op} ends with ${vals.length - c.height} value${vals.length - c.height === 1 ? '' : 's'} too many on the stack`; ctrls.pop(); return c; };
    const labelTypes = (c) => (c.op === 'loop' ? [] : c.end);
    const unreachable = () => { const c = ctrls[ctrls.length - 1]; vals.length = c.height; c.unreachable = true; };
    pushCtrl('func', ty.results, -1);
    for (let pc = 0; pc < f.code.length; pc++) {
      const ins = f.code[pc], op = ins.op, before = vals.slice(), avail = vals.length - ctrls[ctrls.length - 1].height;
      try {
        if (op in BIN) { pop('i32'); pop('i32'); push('i32'); }
        else if (op in UN) { pop('i32'); push('i32'); }
        else if (op === 'i32.const') push('i32');
        else if (op === 'nop') {}
        else if (op === 'unreachable') unreachable();
        else if (op === 'drop') pop();
        else if (op === 'select') { pop('i32'); const a = pop(), b = pop(); push(a === 'unknown' ? b : a); }
        else if (op === 'local.get' || op === 'local.set' || op === 'local.tee') {
          if (ins.imm >= locals.length) throw `local ${ins.imm} does not exist (this function has ${locals.length})`;
          if (op === 'local.get') push(locals[ins.imm]); else if (op === 'local.set') pop(locals[ins.imm]); else { pop(locals[ins.imm]); push(locals[ins.imm]); }
        } else if (op === 'global.get' || op === 'global.set') {
          const g = mod.globals[ins.imm]; if (!g) throw `global ${ins.imm} does not exist`;
          if (op === 'global.get') push('i32'); else { if (!g.mut) throw `global ${ins.imm} is immutable`; pop('i32'); }
        } else if (op in LOAD || op in STORE) {
          if (!mod.memory) throw `${op} needs a memory, and the module has none`;
          const width = op in LOAD ? LOAD[op][0] : STORE[op]; if (2 ** ins.align > width) throw `alignment 2^${ins.align} is larger than the access (${width} bytes)`;
          if (op in LOAD) { pop('i32'); push('i32'); } else { pop('i32'); pop('i32'); }
        } else if (op === 'memory.size') { if (!mod.memory) throw 'memory.size needs a memory'; push('i32'); }
        else if (op === 'memory.grow') { if (!mod.memory) throw 'memory.grow needs a memory'; pop('i32'); push('i32'); }
        else if (op === 'block' || op === 'loop') pushCtrl(op, ins.result, pc);
        else if (op === 'if') { pop('i32'); pushCtrl('if', ins.result, pc); }
        else if (op === 'else') { const c = ctrls[ctrls.length - 1]; if (c.op !== 'if') throw 'else without if'; popCtrl(); pushCtrl('else', c.end, c.at); }
        else if (op === 'end') {
          const c = popCtrl();
          if (c.op === 'if' && c.end.length) throw 'an if with a result needs an else';
          if (c.op !== 'func') for (const t of c.end) push(t);
          else if (pc !== f.code.length - 1) throw 'code after the end of the function';
        } else if (op === 'br' || op === 'br_if') {
          if (ins.imm >= ctrls.length) throw `branch depth ${ins.imm} is out of range: only ${ctrls.length} enclosing labels`;
          const target = ctrls[ctrls.length - 1 - ins.imm], ts = labelTypes(target);
          if (op === 'br_if') pop('i32');
          for (let i = ts.length - 1; i >= 0; i--) pop(ts[i]);
          if (op === 'br') unreachable(); else for (const t of ts) push(t);
        } else if (op === 'return') { const ts = ctrls[0].end; for (let i = ts.length - 1; i >= 0; i--) pop(ts[i]); unreachable(); }
        else if (op === 'call') {
          if (ins.imm >= nf) throw `function ${ins.imm} does not exist`;
          const t = mod.typeOfFunc(ins.imm); for (let i = t.params.length - 1; i >= 0; i--) pop(t.params[i]); for (const r of t.results) push(r);
        } else throw `${op} is not validated by the teaching machine`;
      } catch (e) {
        if (e === 'underflow') e = `type mismatch: ${op === 'end' ? 'the end of the ' + (ctrls.length === 1 ? 'function' : ctrls[ctrls.length - 1].op) : op} needs more values than the stack holds: ${avail === 0 ? 'it is empty' : `it holds ${avail}`}`;
        if (typeof e === 'string') return { ...fail(e, f.index, pc), stack: before };
        throw e;
      }
      if (opts.trace) trace.push({ func: f.index, pc, op, stack: vals.slice(), depth: ctrls.length - 1 });
    }
    if (ctrls.length) return fail('the function body is not closed', f.index, f.code.length - 1);
  }
  return { ok: true, trace };
}

/* ---------- execution ---------- */
// A Machine runs one instance: its memory, globals, a value stack and a stack of frames. step() executes one
// instruction. Calls to imports go to host functions (args) => result, with the machine as `this` and as the
// second argument, so that a host function can read and write the guest's memory.
class Machine {
  constructor(mod, imports = {}, opts = {}) {
    if (!(mod && mod.funcs)) mod = decode(mod);
    this.mod = mod; this.opts = opts;
    this.host = mod.imports.map((im) => {
      const f = imports[im.module] && imports[im.module][im.name];
      if (typeof f !== 'function') throw new LinkError(`unknown import ${im.module}.${im.name}`);
      return f;
    });
    this.memory = new Uint8Array(mod.memory ? mod.memory.min * PAGE : 0);
    this.globals = mod.globals.map((g) => g.init);
    for (const d of mod.datas) { if (d.offset + d.bytes.length > this.memory.length) throw new LinkError('data segment does not fit in memory'); this.memory.set(d.bytes, d.offset); }
    this.stack = []; this.frames = []; this.counters = { steps: 0, crossings: 0 }; this.status = 'idle'; this.result = undefined; this.trapped = null;
    this.maxDepth = opts.maxDepth || 256;
    if (mod.start !== null) { this.invoke(mod.start, []); this.run(); }
  }
  get running() { return this.status === 'running'; }
  get suspended() { return this.status === 'suspended'; }
  view() { return new DataView(this.memory.buffer, this.memory.byteOffset, this.memory.byteLength); }
  exportIndex(name) { const e = this.mod.exports.find((x) => x.kind === 'func' && x.name === name); if (!e) throw new Error(`no exported function "${name}"`); return e.index; }
  call(name, args = []) { this.counters.crossings++; this.invoke(this.exportIndex(name), args); return this; }
  invoke(index, args) {
    const t = this.mod.typeOfFunc(index);
    if (index < this.mod.imports.length) throw new Error('the host calls the host directly');
    const f = this.mod.funcs[index - this.mod.imports.length];
    this.pushFrame(f, args.map((a) => a | 0), t);
    this.status = 'running';
  }
  pushFrame(f, args, t) {
    if (this.frames.length >= this.maxDepth) throw new Trap('call stack exhausted');
    this.frames.push({ f, pc: 0, locals: [...args, ...f.locals.map(() => 0)], labels: [], base: this.stack.length, arity: t.results.length });
  }
  run(limit = Infinity) { let n = 0; while (this.running && n < limit) { this.step(); n++; } return this; }
  trap(e) { this.status = 'trapped'; this.trapped = e; return e; }
  step() {
    if (!this.running) return null;
    const fr = this.frames[this.frames.length - 1], ins = fr.f.code[fr.pc], S = this.stack;
    this.counters.steps++;
    const event = { op: ins.op, func: fr.f.index, pc: fr.pc };
    try {
      const op = ins.op;
      fr.pc++;
      if (op in BIN) { const b = S.pop(), a = S.pop(); S.push(BIN[op](a, b)); }
      else if (op in UN) S.push(UN[op](S.pop()));
      else if (op === 'i32.const') S.push(ins.imm);
      else if (op === 'local.get') S.push(fr.locals[ins.imm]);
      else if (op === 'local.set') fr.locals[ins.imm] = S.pop();
      else if (op === 'local.tee') fr.locals[ins.imm] = S[S.length - 1];
      else if (op === 'global.get') S.push(this.globals[ins.imm]);
      else if (op === 'global.set') this.globals[ins.imm] = S.pop();
      else if (op in LOAD) {
        const [w, signed] = LOAD[op], ea = (S.pop() >>> 0) + ins.offset;
        if (ea + w > this.memory.length) throw new Trap(`out of bounds memory access: ${op} at ${ea}, memory is ${this.memory.length} bytes`);
        const dv = this.view(); S.push(w === 4 ? dv.getInt32(ea, true) : w === 2 ? (signed ? dv.getInt16(ea, true) : dv.getUint16(ea, true)) : (signed ? dv.getInt8(ea) : dv.getUint8(ea)));
        event.mem = { kind: 'load', at: ea, width: w };
      } else if (op in STORE) {
        const w = STORE[op], v = S.pop(), ea = (S.pop() >>> 0) + ins.offset;
        if (ea + w > this.memory.length) throw new Trap(`out of bounds memory access: ${op} at ${ea}, memory is ${this.memory.length} bytes`);
        const dv = this.view(); if (w === 4) dv.setInt32(ea, v, true); else if (w === 2) dv.setInt16(ea, v, true); else dv.setInt8(ea, v);
        event.mem = { kind: 'store', at: ea, width: w };
      } else if (op === 'memory.size') S.push(this.memory.length / PAGE);
      else if (op === 'memory.grow') {
        const n = S.pop() >>> 0, old = this.memory.length / PAGE, max = this.mod.memory.max ?? 65536;
        if (old + n > max || old + n > (this.opts.maxPages || 1024)) S.push(-1);
        else { const m = new Uint8Array((old + n) * PAGE); m.set(this.memory); this.memory = m; S.push(old); }
      } else if (op === 'drop') S.pop();
      else if (op === 'select') { const c = S.pop(), b = S.pop(), a = S.pop(); S.push(c ? a : b); }
      else if (op === 'nop') {}
      else if (op === 'unreachable') throw new Trap('unreachable executed');
      else if (op === 'block' || op === 'loop') fr.labels.push({ ins, pc: fr.pc - 1, height: S.length, arity: op === 'loop' ? 0 : ins.result.length });
      else if (op === 'if') {
        const c = S.pop(); fr.labels.push({ ins, pc: fr.pc - 1, height: S.length, arity: ins.result.length });
        if (!c) { if (ins.else !== undefined) fr.pc = ins.else + 1; else { fr.pc = ins.endAt + 1; fr.labels.pop(); } }
      } else if (op === 'else') { const l = fr.labels.pop(); fr.pc = l.ins.endAt + 1; }
      else if (op === 'end') {
        if (fr.labels.length) fr.labels.pop();
        else this.ret(event);
      } else if (op === 'br' || (op === 'br_if' && S.pop())) this.branch(fr, ins.imm, event);
      else if (op === 'br_if') {}
      else if (op === 'return') this.ret(event);
      else if (op === 'call') {
        const idx = ins.imm, t = this.mod.typeOfFunc(idx), args = S.splice(S.length - t.params.length, t.params.length);
        if (idx < this.mod.imports.length) {
          this.counters.crossings++;
          const im = this.mod.imports[idx];
          event.crossing = { module: im.module, name: im.name, args: args.slice() };
          const r = this.host[idx].call(this, ...args, this);
          if (r === SUSPEND) { this.status = 'suspended'; this.pending = { arity: t.results.length, name: im.name }; event.suspend = true; }
          else if (t.results.length) { S.push(r | 0); event.crossing.result = r | 0; }
          if (this.status === 'exited') { this.frames.length = 0; }
        } else this.pushFrame(this.mod.funcs[idx - this.mod.imports.length], args, t);
      } else throw new Trap(`${op} is not implemented by the teaching machine`);
    } catch (e) { if (e instanceof Trap) { event.trap = e.message; this.trap(e); } else throw e; }
    if (this.opts.fuel !== undefined && this.running && this.counters.steps >= this.opts.fuel) { this.status = 'out of fuel'; event.stop = 'out of fuel'; }
    return event;
  }
  branch(fr, depth, event) {
    const S = this.stack;
    if (depth === fr.labels.length) { this.ret(event); return; }        // a branch to the function's own label returns
    const l = fr.labels[fr.labels.length - 1 - depth];
    const keep = S.splice(S.length - l.arity, l.arity);
    S.length = l.height; S.push(...keep);
    if (l.ins.op === 'loop') { fr.labels.length = fr.labels.length - depth; fr.pc = l.pc + 1; }
    else { fr.labels.length = fr.labels.length - 1 - depth; fr.pc = l.ins.endAt + 1; }
  }
  ret(event) {
    const fr = this.frames.pop(), S = this.stack;
    const keep = S.splice(S.length - fr.arity, fr.arity);
    S.length = fr.base; S.push(...keep);
    event.ret = true;
    if (!this.frames.length) { this.status = 'done'; this.result = keep[0]; }
  }
  exit(code) { this.status = 'exited'; this.result = code; }
  // a suspended call of an import completes with `value` (ignored if the import returns nothing)
  resume(value) {
    if (this.status !== 'suspended') throw new Error(`resume: the machine is ${this.status}, not suspended`);
    if (this.pending.arity) this.stack.push(value | 0);
    this.pending = null; this.status = 'running'; return this;
  }
  // more fuel for a run that stopped with 'out of fuel': it continues at the next instruction
  refuel(n) { this.opts.fuel = this.counters.steps + n; if (this.status === 'out of fuel') this.status = 'running'; return this; }
  snapshot() {
    return {
      memory: Array.from(this.memory), globals: this.globals.slice(), stack: this.stack.slice(), status: this.status, result: this.result,
      counters: { ...this.counters }, pending: this.pending ? { ...this.pending } : null, fuel: this.opts.fuel,
      frames: this.frames.map((fr) => ({ func: fr.f.index, pc: fr.pc, locals: fr.locals.slice(), base: fr.base, arity: fr.arity,
        labels: fr.labels.map((l) => ({ pc: l.pc, height: l.height, arity: l.arity })) })),
    };
  }
  static restore(mod, imports, snap, opts = {}) {
    if (!(mod && mod.funcs)) mod = decode(mod);
    const m = Object.create(Machine.prototype);
    m.mod = mod; m.opts = { ...opts, fuel: opts.fuel ?? snap.fuel }; m.maxDepth = opts.maxDepth || 256;
    m.host = mod.imports.map((im) => { const f = imports[im.module] && imports[im.module][im.name]; if (typeof f !== 'function') throw new LinkError(`unknown import ${im.module}.${im.name}`); return f; });
    m.memory = Uint8Array.from(snap.memory); m.globals = snap.globals.slice(); m.stack = snap.stack.slice();
    m.status = snap.status; m.result = snap.result; m.trapped = null; m.counters = { ...snap.counters }; m.pending = snap.pending ? { ...snap.pending } : null;
    m.frames = snap.frames.map((fr) => { const f = mod.funcs[fr.func - mod.imports.length]; return { f, pc: fr.pc, locals: fr.locals.slice(), base: fr.base, arity: fr.arity, labels: fr.labels.map((l) => ({ ins: f.code[l.pc], pc: l.pc, height: l.height, arity: l.arity })) }; });
    return m;
  }
}
const SUSPEND = Symbol('suspend');
Machine.SUSPEND = SUSPEND;
class LinkError extends Error { constructor(msg) { super(msg); this.name = 'LinkError'; } }

module.exports = { decode, validate, Machine, Trap, LinkError, DecodeError, PAGE };
