// lib/filter11.js — Chapter 11: an event filter for OS-4's message bus. A process hands the kernel a filter, a
// predicate over messages written in a tiny language; the kernel runs it on every message it copies and delivers to
// the process only the messages it accepts. The filter runs three ways, and the chapter measures each in steps:
//
//   interpreted  the filter as postfix bytecode, read by an interpreter written in WAT (INTERP)
//   compiled     the filter translated to one WebAssembly function, one short sequence per bytecode instruction
//   specialised  the filter's parameters bound to their values, then folded with compiler-toolkit (tk.std.fold,
//                two rules for && and ||, tk.std.dce), then compiled
//
//   const F = require('book:lib/filter11');
//   const f = F.parse('to == fs && op == $op');          // type-checked; { root, params, src }
//   F.bytecode(f.root, f.params) → [{ op, k, text }]
//   F.compile(f.root, f.params) → WAT of (func $match (result i32))
//   F.specialise(f, { op: 3 }) → { root, params: [], before, after }   (before/after: node counts)
//   F.filter(f, { mode: 'interpreted' | 'compiled' | 'specialised', values }) → { match(view) → { verdict, steps }, native(view) }
//   F.workload() → { views, run }     the messages of one OS-4 run (Postbox), as the filter sees them
//   new F.Tapped(opts) — a Postbox whose kernel runs taps on every message it copies (lift)
//
// The view of a message that a filter sees, written by the kernel at address 0 of the filter's memory (VIEW bytes):
//   0 from: the sender's process id   4 to: the endpoint's id   8 op: the message's tag   12 len: payload bytes
//   16… the payload: the message after its tag, at most SNAP bytes of it
const { wat } = require('book:lib/wat');
const { decode, validate, Machine } = require('book:lib/machine');
const C = require('book:lib/ctk');
const { tk } = C;

const FIELD = { from: 0, to: 4, op: 8, len: 12 };
const SNAP = 112, VIEW = 16 + SNAP, PARAMS = 128, STACK = 192, PROG = 256;
// the workload's endpoints and tags, usable by name in filters
// OS-4's endpoints in the workload below, the tags of its two contracts (Chapter 8), and ANY for a parameter that
// matches every value
const NAMES = { console: 0, files: 1, tap: 2, write: 1, done: 2, get: 1, data: 2, error: 3, ANY: -1 };

/* ---------- the filter IR, built with compiler-toolkit ---------- */
const u = (x) => x >>> 0;
const Filter = tk.ir('filter')
  .op('const', { attrs: { n: 'i32' }, constant: true, eval: (_, { n }) => n })
  .op('arg', { attrs: { pname: 'str' }, eval: (_, { pname }, ctx) => (ctx && ctx.params ? ctx.params[pname] : undefined) })
  .op('field', { attrs: { fname: 'str' }, eval: (_, { fname }, ctx) => (ctx && ctx.msg ? ctx.msg[fname] : undefined) })
  // byte[i] is the payload byte i, or 0 when i is not below len; fold cannot evaluate it, since it needs a message
  .op('byte', { args: 1, eval: ([i], _, ctx) => (ctx && ctx.msg ? (u(i) < u(ctx.msg.len) ? ctx.msg.payload[i] : 0) : undefined) })
  .op('eq', { args: 2, eval: ([a, b]) => +(a === b) })
  .op('ne', { args: 2, eval: ([a, b]) => +(a !== b) })
  .op('lt', { args: 2, eval: ([a, b]) => +(u(a) < u(b)) })
  .op('le', { args: 2, eval: ([a, b]) => +(u(a) <= u(b)) })
  .op('gt', { args: 2, eval: ([a, b]) => +(u(a) > u(b)) })
  .op('ge', { args: 2, eval: ([a, b]) => +(u(a) >= u(b)) })
  .op('and', { args: 2, eval: ([a, b]) => a & b })
  .op('or', { args: 2, eval: ([a, b]) => a | b })
  .op('not', { args: 1, eval: ([a]) => +(a === 0) })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('sub', { args: 2, eval: ([a, b]) => (a - b) | 0 })
  .op('mul', { args: 2, eval: ([a, b]) => Math.imul(a, b) })
  .op('band', { args: 2, eval: ([a, b]) => a & b });

/* ---------- the language: a parser that type-checks as it builds the IR ---------- */
// expr := and ('||' and)* ; and := not ('&&' not)* ; not := '!' not | cmp ; cmp := sum (relop sum)?
// sum := prod (('+'|'-') prod)* ; prod := atom (('*'|'&') atom)* ; atom := number | name | $param | byte[sum] | (expr)
const REL = { '==': 'eq', '!=': 'ne', '<': 'lt', '<=': 'le', '>': 'gt', '>=': 'ge' };
function parse(src, { names = NAMES } = {}) {
  const toks = src.match(/\s*(0x[0-9a-fA-F]+|\d+|\$?[A-Za-z_]\w*|==|!=|<=|>=|&&|\|\||[<>!()[\]+\-*&])/gy);
  if (!toks || toks.join('').length !== src.replace(/\s+$/, '').length) throw new SyntaxError(`filter: cannot read "${src}"`);
  const t = toks.map((s) => s.trim()); let k = 0;
  const b = Filter.builder(), params = [];
  const peek = () => t[k], take = (s) => { if (t[k] !== s) throw new SyntaxError(`filter: expected ${s} at "${t.slice(k).join(' ') || 'the end'}"`); k++; };
  const want = (x, ty, what) => { if (x.ty !== ty) throw new TypeError(`filter: ${what} needs ${ty === 'bool' ? 'a condition' : 'a number'}`); return x.v; };
  const bin = (op, a, c, ta, tr) => ({ v: b[op](want(a, ta, op), want(c, ta, op)), ty: tr });
  function expr() { let a = and(); while (peek() === '||') { k++; a = bin('or', a, and(), 'bool', 'bool'); } return a; }
  function and() { let a = not(); while (peek() === '&&') { k++; a = bin('and', a, not(), 'bool', 'bool'); } return a; }
  function not() { if (peek() === '!') { k++; const a = not(); return { v: b.not(want(a, 'bool', '!')), ty: 'bool' }; } return cmp(); }
  function cmp() { const a = sum(); if (peek() in REL) { const op = REL[t[k++]]; return bin(op, a, sum(), 'int', 'bool'); } return a; }
  function sum() { let a = prod(); while (peek() === '+' || peek() === '-') { const op = t[k++] === '+' ? 'add' : 'sub'; a = bin(op, a, prod(), 'int', 'int'); } return a; }
  function prod() { let a = atom(); while (peek() === '*' || peek() === '&') { const op = t[k++] === '*' ? 'mul' : 'band'; a = bin(op, a, atom(), 'int', 'int'); } return a; }
  function atom() {
    const s = t[k++];
    if (s === undefined) throw new SyntaxError('filter: unexpected end');
    if (s === '(') { const a = expr(); take(')'); return a; }
    if (/^(0x[0-9a-fA-F]+|\d+)$/.test(s)) return { v: b.const(Number(s) | 0), ty: 'int' };
    if (s === 'byte') { take('['); const i = sum(); take(']'); return { v: b.byte(want(i, 'int', 'byte[…]')), ty: 'int' }; }
    if (s in FIELD) return { v: b.field(s), ty: 'int' };
    if (s[0] === '$') { const p = s.slice(1); if (!params.includes(p)) params.push(p); return { v: b.arg(p), ty: 'int' }; }
    if (s in names) return { v: b.const(names[s]), ty: 'int' };
    throw new SyntaxError(`filter: unknown name ${s}`);
  }
  const r = expr();
  if (k < t.length) throw new SyntaxError(`filter: unexpected "${t[k]}"`);
  want(r, 'bool', 'a filter');
  return { root: r.v, params, src };
}

// the nodes of the expression reached from the root, children first (a tree walk: shared nodes count each time)
function postorder(v, out = []) { for (const a of v.args) postorder(a, out); out.push(v); return out; }
const size = (root) => postorder(root).length;
// print an expression back as filter source, with as few parentheses as the grammar needs
const PREC = { or: 1, and: 2, not: 3, eq: 4, ne: 4, lt: 4, le: 4, gt: 4, ge: 4, add: 5, sub: 5, mul: 6, band: 6 };
const SYM = { or: '||', and: '&&', eq: '==', ne: '!=', lt: '<', le: '<=', gt: '>', ge: '>=', add: '+', sub: '-', mul: '*', band: '&' };
function show(v, ctx = 0) {
  const k = v.kind; let s, p = 9;
  if (k === 'const') s = String(v.n); else if (k === 'arg') s = '$' + v.pname; else if (k === 'field') s = v.fname;
  else if (k === 'byte') s = `byte[${show(v.arg(0))}]`;
  else if (k === 'not') { p = PREC.not; s = '!' + show(v.arg(0), p); }
  else { p = PREC[k]; s = `${show(v.arg(0), p)} ${SYM[k]} ${show(v.arg(1), p + 1)}`; }
  return p < ctx ? `(${s})` : s;
}

/* ---------- bytecode: the expression in postfix, two words per instruction ---------- */
// Opcodes are numbered so that the interpreter's chain of tests meets the common ones first.
const OP = { RET: 0, FIELD: 1, PUSH: 2, PARAM: 3, BYTE: 4, NOT: 5, EQ: 6, AND: 7, OR: 8, NE: 9, LT: 10, LE: 11, GT: 12, GE: 13, ADD: 14, SUB: 15, MUL: 16, BAND: 17 };
const OPNAME = Object.fromEntries(Object.entries(OP).map(([k, v]) => [v, k]));
function bytecode(root, params = []) {
  const code = [];
  for (const v of postorder(root)) {
    const k = v.kind;
    if (k === 'const') code.push([OP.PUSH, v.n]); else if (k === 'field') code.push([OP.FIELD, FIELD[v.fname]]);
    else if (k === 'arg') code.push([OP.PARAM, params.indexOf(v.pname)]);
    else code.push([OP[k === 'band' ? 'BAND' : k.toUpperCase()], 0]);
  }
  code.push([OP.RET, 0]);
  return code.map(([op, k]) => ({ op, k, text: [OP.FIELD, OP.PUSH, OP.PARAM].includes(op) ? `${OPNAME[op]} ${op === OP.FIELD ? Object.keys(FIELD).find((f) => FIELD[f] === k) : k}` : OPNAME[op] }));
}
const encode = (code) => { const b = new Uint8Array(code.length * 8), dv = new DataView(b.buffer); code.forEach((c, i) => { dv.setInt32(i * 8, c.op, true); dv.setInt32(i * 8 + 4, c.k, true); }); return b; };

// The interpreter, in WAT. It fetches an instruction (opcode, operand), finds its case by a chain of tests (the book's
// subset has no jump table), pops operands from a stack in memory and pushes the result.
const INTERP = `(module
  (memory 1)
  (func $run (export "run") (result i32) (local $pc i32) (local $sp i32) (local $op i32) (local $k i32) (local $a i32) (local $b i32)
    i32.const ${PROG}
    local.set $pc
    i32.const ${STACK}
    local.set $sp
    loop $next
      local.get $pc
      i32.load
      local.set $op
      local.get $pc
      i32.load offset=4
      local.set $k
      local.get $pc
      i32.const 8
      i32.add
      local.set $pc
      block $push
        block $binary
          local.get $op
          i32.const ${OP.EQ}
          i32.ge_u
          br_if $binary
          local.get $op
          i32.const ${OP.FIELD}
          i32.eq
          if
            local.get $k
            i32.load
            local.set $a
            br $push
          end
          local.get $op
          i32.const ${OP.PUSH}
          i32.eq
          if
            local.get $k
            local.set $a
            br $push
          end
          local.get $op
          i32.const ${OP.PARAM}
          i32.eq
          if
            local.get $k
            i32.const 2
            i32.shl
            i32.load offset=${PARAMS}
            local.set $a
            br $push
          end
          local.get $sp
          i32.const 4
          i32.sub
          local.tee $sp
          i32.load
          local.set $a
          local.get $op
          i32.eqz
          if
            local.get $a
            return
          end
          local.get $op
          i32.const ${OP.BYTE}
          i32.eq
          if
            local.get $a
            i32.const ${FIELD.len}
            i32.load
            i32.lt_u
            if (result i32)
              local.get $a
              i32.load8_u offset=16
            else
              i32.const 0
            end
            local.set $a
            br $push
          end
          local.get $a
          i32.eqz
          local.set $a
          br $push
        end
        local.get $sp
        i32.const 4
        i32.sub
        local.tee $sp
        i32.load
        local.set $b
        local.get $sp
        i32.const 4
        i32.sub
        local.tee $sp
        i32.load
        local.set $a
${[['EQ', 'i32.eq'], ['AND', 'i32.and'], ['OR', 'i32.or'], ['NE', 'i32.ne'], ['LT', 'i32.lt_u'], ['LE', 'i32.le_u'], ['GT', 'i32.gt_u'], ['GE', 'i32.ge_u'], ['ADD', 'i32.add'], ['SUB', 'i32.sub'], ['MUL', 'i32.mul']].map(([n, ins]) =>
`        local.get $op
        i32.const ${OP[n]}
        i32.eq
        if
          local.get $a
          local.get $b
          ${ins}
          local.set $a
          br $push
        end`).join('\n')}
        local.get $a
        local.get $b
        i32.and
        local.set $a
      end
      local.get $sp
      local.get $a
      i32.store
      local.get $sp
      i32.const 4
      i32.add
      local.set $sp
      br $next
    end
    unreachable))`;

// The role of each instruction of INTERP, by its pc (the listing is one instruction per line): 'setup', 'fetch'
// (read the opcode and operand, advance pc, branch back), 'dispatch' (the tests that find the case, and the
// branches and ends that leave it), 'stack' (pops and pushes of the operand stack in memory) and 'work' (what the
// bytecode instruction itself asks for: the load, the comparison, the and).
function interpRoles() {
  const lines = INTERP.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('(module') && !l.startsWith('(memory') && !l.startsWith('(func'));
  const ins = lines.map((l) => l.replace(/\)+$/, '').trim()).filter(Boolean);
  const roles = []; let mode = 'setup', inCase = false;
  for (let i = 0; i < ins.length; i++) {
    const l = ins[i];
    if (l === 'loop $next') { roles.push('setup'); mode = 'fetch'; continue; }
    if (mode === 'fetch') { roles.push('fetch'); if (l === 'local.set $pc') mode = 'body'; continue; }
    if (mode === 'setup') { roles.push('setup'); continue; }
    if (l === 'br $next') { roles.push('fetch'); continue; }
    if (/^local\.get \$sp$/.test(l) || (/^(i32\.const 4|i32\.sub|i32\.add|local\.tee \$sp|local\.set \$sp)$/.test(l) && roles[roles.length - 1] === 'stack') || (/^i32\.load$/.test(l) && ins[i - 1] === 'local.tee $sp') || (/^local\.set \$[ab]$/.test(l) && ins[i - 1] === 'i32.load' && ins[i - 2] === 'local.tee $sp') || (/^local\.get \$a$/.test(l) && ins[i - 1] === 'local.get $sp') || (l === 'i32.store' && ins[i - 1] === 'local.get $a' && ins[i - 2] === 'local.get $sp')) { roles.push('stack'); continue; }
    if (l === 'br $push' || l === 'return') { roles.push(l === 'return' ? 'work' : 'dispatch'); inCase = false; continue; }
    if (/^local\.get \$op$/.test(l) || (/^(i32\.const \d+|i32\.eq|i32\.ge_u|i32\.eqz|br_if \$binary)$/.test(l) && roles[roles.length - 1] === 'dispatch' && !inCase) || l.startsWith('block') || (l === 'end' && !inCase)) { roles.push('dispatch'); continue; }
    if (l === 'if' && roles[roles.length - 1] === 'dispatch') { roles.push('dispatch'); inCase = true; continue; }
    roles.push(l === 'unreachable' ? 'setup' : 'work');
  }
  roles.push('setup');   // the function's own end
  return roles;
}

/* ---------- compiling: one short WebAssembly sequence per bytecode instruction ---------- */
const INS = { eq: 'i32.eq', ne: 'i32.ne', lt: 'i32.lt_u', le: 'i32.le_u', gt: 'i32.gt_u', ge: 'i32.ge_u', and: 'i32.and', or: 'i32.or', add: 'i32.add', sub: 'i32.sub', mul: 'i32.mul', band: 'i32.and' };
function compileBody(root, params = []) {
  const out = [];
  for (const v of postorder(root)) {
    const k = v.kind;
    if (k === 'const') out.push(`i32.const ${v.n}`);
    else if (k === 'field') out.push(`i32.const ${FIELD[v.fname]}`, 'i32.load');
    else if (k === 'arg') out.push(`i32.const ${PARAMS + 4 * params.indexOf(v.pname)}`, 'i32.load');
    else if (k === 'byte') out.push('local.tee $i', `i32.const ${FIELD.len}`, 'i32.load', 'i32.lt_u', 'if (result i32)', '  local.get $i', '  i32.load8_u offset=16', 'else', '  i32.const 0', 'end');
    else if (k === 'not') out.push('i32.eqz');
    else out.push(INS[k]);
  }
  return out;
}
function compile(root, params = []) {
  const body = compileBody(root, params).map((l) => '    ' + l).join('\n');
  return `(module\n  (memory 1)\n  (func $match (export "match") (result i32) (local $i i32)\n${body}))`;
}

/* ---------- specialising: bind the parameters, fold, simplify && and ||, remove what is dead ---------- */
const logic = tk.rules('logic', Filter)
  .rule('and-true').match('and(const 1, x)').to(({ x }) => x)
  .rule('and-true-r').match('and(x, const 1)').to(({ x }) => x)
  .rule('and-false').match('and(const 0, _)').to((_, b) => b.const(0))
  .rule('and-false-r').match('and(_, const 0)').to((_, b) => b.const(0))
  .rule('or-true').match('or(const 1, _)').to((_, b) => b.const(1))
  .rule('or-true-r').match('or(_, const 1)').to((_, b) => b.const(1))
  .rule('or-false').match('or(const 0, x)').to(({ x }) => x)
  .rule('or-false-r').match('or(x, const 0)').to(({ x }) => x);
const simplify = tk.pass('logic').rules(logic);
const bind = (values) => tk.pass('bind').each((v) => { if (v.is('arg') && v.pname in values) v.replaceWith((b) => b.const(values[v.pname] | 0)); });
// rebuild an expression in a fresh builder, so that each filter is its own graph (tk.std.dce works on a whole graph)
function copy(root) {
  const b = Filter.builder(), memo = new Map();
  const go = (v) => { if (memo.has(v)) return memo.get(v); const args = v.args.map(go); const r = b[v.kind](...args, v.attrs); memo.set(v, r); return r; };
  return go(root);
}
function specialise(f, values) {
  const before = size(f.root);
  const root = copy(f.root).apply(tk.seq(bind(values), tk.fixpoint(tk.seq(tk.std.fold, simplify)), tk.std.dce));
  return { root, params: f.params.filter((p) => !(p in values)), src: show(root), before, after: size(root), values };
}

/* ---------- running a filter on the teaching machine and on the browser's engine ---------- */
function writeView(mem, view, params = [], values = {}) {
  const dv = new DataView(mem.buffer, mem.byteOffset, mem.byteLength);
  const n = Math.min(view.len, SNAP);
  dv.setInt32(0, view.from, true); dv.setInt32(4, view.to, true); dv.setInt32(8, view.op, true); dv.setInt32(12, n, true);
  mem.fill(0, 16, VIEW); mem.set(view.payload.subarray(0, n), 16);
  params.forEach((p, i) => dv.setInt32(PARAMS + 4 * i, values[p] | 0, true));
}
// mode: 'interpreted' (bytecode in memory, INTERP runs it), 'compiled', or 'specialised' (values bound, then compiled)
function filter(f, { mode = 'compiled', values = {} } = {}) {
  let root = f.root, params = f.params, src, entry, prog = null;
  if (mode === 'specialised') ({ root, params } = specialise(f, values));
  if (mode === 'interpreted') { src = INTERP; entry = 'run'; prog = encode(bytecode(root, params)); }
  else { src = compile(root, params); entry = 'match'; }
  const bytes = wat(src), mod = decode(bytes), v = validate(mod);
  if (!v.ok) throw new Error(`filter does not validate: ${v.error}`);
  const m = new Machine(mod, {});
  if (prog) m.memory.set(prog, PROG);
  const native = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
  const nmem = () => new Uint8Array(native.exports.memory ? native.exports.memory.buffer : new ArrayBuffer(0));
  return {
    mode, src, root, params, bytes, prog, code: prog ? bytecode(root, params) : null,
    match(view, { trace = false } = {}) {
      writeView(m.memory, view, params, values);
      const s0 = m.counters.steps, events = [];
      m.stack.length = 0;   // the results of earlier calls stay on the machine's stack; this run starts empty
      m.call(entry);
      while (m.running) { const e = m.step(); if (trace) events.push({ ...e, stack: m.stack.slice(), locals: m.frames.length ? m.frames[m.frames.length - 1].locals.slice() : [], ...(prog ? { ostack: Array.from(new Int32Array(m.memory.slice(STACK, STACK + 64).buffer)) } : {}) }); }
      if (m.status !== 'done') throw new Error(`filter ${m.status}: ${m.trapped && m.trapped.message}`);
      return { verdict: m.result, steps: m.counters.steps - s0, events };
    },
    // the browser's engine: the module has no exported memory, so the view is passed by re-instantiating with data
    native(view) {
      const inst = nativeWith(src, entry, view, params, values, prog);
      return inst();
    },
  };
}
// The native run: the same module with an exported memory, the view (and program) written into it before the call.
const nativeCache = new Map();
function nativeWith(src, entry, view, params, values, prog) {
  const key = src;
  let inst = nativeCache.get(key);
  if (!inst) { const s = src.replace('(memory 1)', '(memory (export "mem") 1)'); inst = new WebAssembly.Instance(new WebAssembly.Module(wat(s)), {}); nativeCache.set(key, inst); }
  const mem = new Uint8Array(inst.exports.mem.buffer);
  writeView(mem, view, params, values); if (prog) mem.set(prog, PROG);
  return () => inst.exports[entry]();
}
// the reference: the IR's own eval lambdas, in JavaScript
const reference = (f, view, values = {}) => Filter.eval(f.root, { msg: { ...view, len: Math.min(view.len, SNAP) }, params: values });

/* ---------- the bus: OS-4 with taps ---------- */
// A tap is a filter the kernel runs on every message it copies (Postbox.lift), with the process to deliver the
// accepted messages to: it serves the endpoint `ep`, and receives each one as the filter's view of it. With no
// filter, every message is delivered; with no endpoint, the tap only counts. Running a filter is one crossing
// (the kernel calls the filter's export); delivering a message is OS-4's own work: a copy into the receiver and a
// switch to it, counted by OS-4.
const { Postbox } = require('book:lib/os4');
class Tapped extends Postbox {
  constructor(opts) { super(opts); this.taps = []; this.views = []; }
  tap({ filter = null, ep = null } = {}) {
    const t = { filter, ep: ep ? this.eps.get(ep) : null, runs: 0, steps: 0, matches: 0 };
    this.taps.push(t); return t;
  }
  lift(p, ch, ptr, len, dir) {
    const msg = super.lift(p, ch, ptr, len, dir);
    if (typeof msg === 'number') return msg;
    const view = { from: p.pid, to: ch.ep.id, op: msg.tag, len: msg.len - 4, payload: msg.raw.slice(4) };
    this.views.push(view);
    for (const t of this.taps) {
      if (t.filter) { const r = t.filter.match(view); t.runs++; t.steps += r.steps; if (!r.verdict) continue; }
      t.matches++;
      if (!t.ep) continue;
      const raw = new Uint8Array(16 + Math.min(view.len, SNAP));
      writeView(raw, view);
      const copy = { tag: 0, name: 'tap', raw, len: raw.length };
      if (t.ep.receivers.length) this.handOver(t.ep.receivers.shift(), copy, p, false);
      else t.ep.queue.push({ msg: copy, from: p });
    }
    return msg;
  }
}
// The monitor: serves the tap endpoint and counts the messages it accepts in global 0. With a filter, it runs the
// filter's compiled code on each message itself (the filter in user space); without, it counts every delivery.
const monitor = (f) => `(module
  (import "ipc" "recv" (func $recv (param i32 i32 i32) (result i32)))
  (memory 1)
  (global $count (export "count") (mut i32) (i32.const 0))
${f ? `  (func $match (result i32) (local $i i32)\n${compileBody(f.root, f.params).map((l) => '    ' + l).join('\n')})\n` : ''}  (func $start (export "_start")
    loop $next
      i32.const 0
      i32.const 0
      i32.const ${VIEW}
      call $recv
      drop
${f ? '      call $match\n' : '      i32.const 1\n'}      global.get $count
      i32.add
      global.set $count
      br $next
    end))`;
// One OS-4 system (Chapter 8's console and file servers) with five clients: three cats (one of a missing file),
// a client that writes `lines` lines, and hello. mode: 'record' (a tap that only records), 'user' (every message
// copied to a monitor that filters it), 'kernel' (the kernel runs the compiled filter and copies the matches).
function bus({ mode = 'record', f = null, lines = 10, len = 20 } = {}) {
  const P = require('book:lib/programs-08');
  const k = new Tapped({ fuel: 5000000 });
  k.endpoint('console', P.CONSOLE); k.endpoint('files', P.FILES); k.endpoint('tap', null);
  k.spawn('console', P.consoleServer, { handles: [['console', 'serve']], devices: ['console'] });
  k.spawn('files', P.fileServer, { handles: [['files', 'serve']] });
  if (mode === 'user') { k.spawn('monitor', monitor(f), { handles: [['tap', 'serve']] }); k.tap({ ep: 'tap' }); }
  else if (mode === 'kernel') { k.spawn('monitor', monitor(null), { handles: [['tap', 'serve']] }); k.tap({ filter: filter(f), ep: 'tap' }); }
  else { k.spawn('monitor', monitor(null), { handles: [['tap', 'serve']] }); k.tap({}); }
  for (const name of ['motd', 'notes', 'nothing']) k.spawn(`cat ${name}`, P.cat4(name), { handles: ['console', 'files'] });
  k.spawn('lines', P.lines({ mode: 'call', n: lines, len }), { handles: ['console'] });
  k.spawn('hello', P.hello4, { handles: ['console'] });
  const run = k.run();
  const mon = k.procs.find((p) => p.name === 'monitor');
  return { kernel: k, run, views: k.views, count: mon.m.globals[0], tap: k.taps[0], output: run.output };
}
const workload = (opts) => bus({ mode: 'record', ...opts });

module.exports = { bind, simplify, copy, interpRoles, Tapped, monitor, bus, workload, Filter, NAMES, FIELD, SNAP, VIEW, PARAMS, STACK, PROG, OP, OPNAME, INTERP, parse, show, size, postorder, bytecode, encode, compile, compileBody, specialise, filter, reference, writeView };
