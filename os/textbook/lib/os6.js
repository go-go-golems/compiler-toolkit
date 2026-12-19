// lib/os6.js — OS-6 "Sieve": a kernel that runs extension code on its message path only after a verifier has
// proved it safe. The verifier is an abstract interpreter over the book's WebAssembly subset: it tracks an interval
// of possible values for every local and every operand-stack slot, joins the facts where control flow merges,
// refines them at conditional branches, and proves that every memory access stays inside the extension's regions,
// that every helper is called with arguments it accepts, and that every loop ends. Chapter 12 builds it.
//
//   const { verify, Sieve } = require('book:lib/os6');
//   verify(bytes, { links: true, loops: 'unroll' | 'widen', trace: true }) → { ok, error, pc, work, states, trace, loops }
//   const k = new Sieve({ links, loops });
//   const ext = k.load(src, { name })        // throws a Rejected error with the verifier's reason, or returns the extension
//   ext.match(view) → { verdict, steps }     // run it on one message (the tap interface of lib/filter11.js)
//   ext.map, ext.out                         // its map (16 counters) and the bytes it emitted
//
// The dialect: one exported function run(len) → i32; imports only Sieve's helpers; no globals, no memory.grow,
// no unreachable, no calls between functions. The memory of an extension, which the kernel also uses:
//   view     0 …  127   the message as Chapter 11's filters see it (header, payload), zero-filled; read only
//   kernel 128 … 1023   the kernel's ring of the last seven messages; the extension may not touch it
//   scratch 1024 … 1535 the extension's own working memory; read and write
const { wat } = require('book:lib/wat');
const { decode, validate, Machine } = require('book:lib/machine');

const U = 0xffffffff, W = 0x100000000;
const REGION = { view: [0, 128], kernel: [128, 1024], scratch: [1024, 1536] };
const LEN = 112, RING = 7;
const LIMITS = { iterations: Infinity, work: 100000 };   // Linux stops at a million instructions analysed
// Helper functions: what the verifier requires of the arguments, and the interval of the result.
const HELPERS = {
  map_get: { params: 1, result: true, doc: 'map_get(key) → value; a key outside 0…15 reads 0' },
  map_add: { params: 2, result: false, doc: 'map_add(key, delta); a key outside 0…15 is ignored' },
  emit: { params: 2, result: false, doc: 'emit(ptr, n): copy n bytes of scratch to the subscriber', check: 'emit' },
};

/* ---------- the abstract domain: intervals of unsigned 32-bit values ---------- */
// An interval is { lo, hi } with 0 ≤ lo ≤ hi ≤ 2^32 − 1; null is bottom, the empty set (no value: unreachable).
const iv = (lo, hi) => ({ lo, hi });
const TOP = iv(0, U);
const K = (c) => iv(c >>> 0, c >>> 0);
const ijoin = (a, b) => (!a ? b : !b ? a : iv(Math.min(a.lo, b.lo), Math.max(a.hi, b.hi)));
const imeet = (a, b) => { if (!a || !b) return null; const lo = Math.max(a.lo, b.lo), hi = Math.min(a.hi, b.hi); return lo <= hi ? iv(lo, hi) : null; };
const ileq = (a, b) => !a || (!!b && b.lo <= a.lo && a.hi <= b.hi);
const iwiden = (a, b) => (!a ? b : !b ? a : iv(b.lo < a.lo ? 0 : a.lo, b.hi > a.hi ? U : a.hi));
const isConst = (a) => a && a.lo === a.hi;
const show = (a) => (!a ? '⊥' : a.lo === a.hi ? String(a.lo) : a.lo === 0 && a.hi === U ? '⊤' : `[${a.lo}, ${a.hi === U ? '2³²−1' : a.hi}]`);
const SMAX = 0x7fffffff, nonneg = (a) => a.hi <= SMAX;
const pow2above = (x) => { let p = 1; while (p <= x && p < W) p *= 2; return p; };

// Transfer functions for the binary operations. Each is sound: for every x in a and y in b, op(x, y) is in the
// result (checks/12-verifiers.js samples this, in the manner of Agni). bug: 'sub' installs a broken subtraction.
function binop(op, a, b, bug) {
  const both = isConst(a) && isConst(b);
  switch (op) {
    case 'i32.add': { const lo = a.lo + b.lo, hi = a.hi + b.hi; return hi <= U ? iv(lo, hi) : lo > U ? iv(lo - W, hi - W) : TOP; }
    case 'i32.sub': {
      const lo = a.lo - b.hi, hi = a.hi - b.lo;
      if (bug === 'sub') return iv(Math.max(0, a.lo - b.lo), Math.max(0, a.hi - b.hi));   // wrong bounds, and no wraparound
      return lo >= 0 ? iv(lo, hi) : hi < 0 ? iv(lo + W, hi + W) : TOP;
    }
    case 'i32.mul': { const hi = a.hi * b.hi; return hi <= U ? iv(a.lo * b.lo, hi) : TOP; }
    case 'i32.and': return both ? K(a.lo & b.lo) : iv(0, Math.min(a.hi, b.hi));
    case 'i32.or': return both ? K(a.lo | b.lo) : iv(Math.max(a.lo, b.lo), Math.min(U, pow2above(Math.max(a.hi, b.hi)) - 1));
    case 'i32.xor': return both ? K(a.lo ^ b.lo) : iv(0, Math.min(U, pow2above(Math.max(a.hi, b.hi)) - 1));
    case 'i32.shl': if (isConst(b)) { const k = b.lo & 31, hi = a.hi * 2 ** k; return hi <= U ? iv(a.lo * 2 ** k, hi) : TOP; } return TOP;
    case 'i32.shr_u': if (isConst(b)) { const k = b.lo & 31; return iv(Math.floor(a.lo / 2 ** k), Math.floor(a.hi / 2 ** k)); } return iv(0, a.hi);
    case 'i32.shr_s': if (isConst(b) && nonneg(a)) { const k = b.lo & 31; return iv(Math.floor(a.lo / 2 ** k), Math.floor(a.hi / 2 ** k)); } return TOP;
    case 'i32.div_u': return iv(Math.floor(a.lo / b.hi), Math.floor(a.hi / b.lo));
    case 'i32.rem_u': return iv(0, Math.min(a.hi, b.hi - 1));
    case 'i32.div_s': return iv(Math.floor(a.lo / b.hi), Math.floor(a.hi / b.lo));
    case 'i32.rem_s': return iv(0, Math.min(a.hi, b.hi - 1));
    case 'i32.eq': return both ? K(+(a.lo === b.lo)) : !imeet(a, b) ? K(0) : iv(0, 1);
    case 'i32.ne': return both ? K(+(a.lo !== b.lo)) : !imeet(a, b) ? K(1) : iv(0, 1);
    case 'i32.lt_u': return a.hi < b.lo ? K(1) : a.lo >= b.hi ? K(0) : iv(0, 1);
    case 'i32.le_u': return a.hi <= b.lo ? K(1) : a.lo > b.hi ? K(0) : iv(0, 1);
    case 'i32.gt_u': return a.lo > b.hi ? K(1) : a.hi <= b.lo ? K(0) : iv(0, 1);
    case 'i32.ge_u': return a.lo >= b.hi ? K(1) : a.hi < b.lo ? K(0) : iv(0, 1);
    case 'i32.lt_s': case 'i32.le_s': case 'i32.gt_s': case 'i32.ge_s':
      return nonneg(a) && nonneg(b) ? binop(op.replace('_s', '_u'), a, b) : iv(0, 1);
    default: return TOP;   // rotl, rotr
  }
}
const UNARY = { 'i32.eqz': (a) => (isConst(a) ? K(+(a.lo === 0)) : a.lo > 0 ? K(0) : iv(0, 1)), 'i32.clz': () => iv(0, 32), 'i32.ctz': () => iv(0, 32), 'i32.popcnt': () => iv(0, 32) };
const LOADS = { 'i32.load8_u': [1, iv(0, 255)], 'i32.load16_u': [2, iv(0, 65535)], 'i32.load8_s': [1, TOP], 'i32.load16_s': [2, TOP], 'i32.load': [4, TOP] };
const STORES = { 'i32.store8': 1, 'i32.store16': 2, 'i32.store': 4 };
const CMPS = new Set(['i32.eq', 'i32.ne', 'i32.lt_u', 'i32.le_u', 'i32.gt_u', 'i32.ge_u', 'i32.lt_s', 'i32.le_s', 'i32.gt_s', 'i32.ge_s']);
const NEG = { 'i32.eq': 'i32.ne', 'i32.ne': 'i32.eq', 'i32.lt_u': 'i32.ge_u', 'i32.ge_u': 'i32.lt_u', 'i32.le_u': 'i32.gt_u', 'i32.gt_u': 'i32.le_u',
  'i32.lt_s': 'i32.ge_s', 'i32.ge_s': 'i32.lt_s', 'i32.le_s': 'i32.gt_s', 'i32.gt_s': 'i32.le_s' };

/* ---------- abstract states ---------- */
// A state is { locals: [interval], stack: [entry] }, or null (bottom: no execution reaches this point). A stack
// entry is { v: interval, links: [{ l, d }], cmp }: links say that the value equals local l plus d at this point
// (so a branch on the value can refine the local), and cmp records the comparison that produced a 0/1 value.
const entry = (v, links = [], cmp = null) => ({ v, links, cmp });
const clone = (S) => S && { locals: S.locals.slice(), stack: S.stack.slice() };
function sjoin(A, B) {
  if (!A) return B && clone(B); if (!B) return clone(A);
  return { locals: A.locals.map((a, i) => ijoin(a, B.locals[i])), stack: A.stack.map((e, i) => entry(ijoin(e.v, B.stack[i].v), sameLinks(e.links, B.stack[i].links))) };
}
const sameLinks = (a, b) => a.filter((x) => b.some((y) => y.l === x.l && y.d === x.d));
const stateKey = (S) => S.locals.map((a) => `${a.lo}:${a.hi}`).join(',') + '|' + S.stack.map((e) => `${e.v.lo}:${e.v.hi}`).join(',');
function sleq(A, B) { if (!A) return true; if (!B) return false; return A.locals.every((a, i) => ileq(a, B.locals[i])) && A.stack.every((e, i) => ileq(e.v, B.stack[i].v)); }
function swiden(A, B) { if (!A) return clone(B); return { locals: A.locals.map((a, i) => iwiden(a, B.locals[i])), stack: A.stack.map((e, i) => entry(iwiden(e.v, B.stack[i].v), sameLinks(e.links, B.stack[i].links))) }; }
// a local was written: no stack value equals its old value any more
function unlink(S, l) {
  const strip = (e) => entry(e.v, e.links.filter((x) => x.l !== l), e.cmp && stripCmp(e.cmp, l));
  const stripCmp = (c, l2) => (c.parts ? { ...c, parts: c.parts.map((p) => stripCmp(p, l2)) } : { ...c, a: strip(c.a), b: c.b && strip(c.b) });
  S.stack = S.stack.map(strip);
}

/* ---------- refinement at a conditional branch ---------- */
// Assume the condition c is true (truth) or false, and narrow what the comparison that produced it implies.
// Returns the refined state, or null when that outcome is impossible.
function refine(S0, c, truth) {
  if (!S0) return null;
  if (truth && c.v.hi === 0) return null;
  if (!truth && c.v.lo > 0) return null;
  const S = clone(S0);
  const narrow = (e, to) => {   // the value of entry e is in `to`: narrow every local it is linked to
    const n = imeet(e.v, to); if (!n) return false;
    for (const { l, d } of e.links) { const x = imeet(S.locals[l], d >= 0 ? iv(n.lo - d, n.hi - d) : iv(n.lo - d, Math.min(U, n.hi - d))); if (!x) return false; S.locals[l] = x; }
    return true;
  };
  const apply = (cmp, t) => {
    if (cmp.parts) { if (cmp.op === 'and' && t) return cmp.parts.every((p) => apply(p, true)); if (cmp.op === 'or' && !t) return cmp.parts.every((p) => apply(p, false)); return true; }
    if (cmp.op === 'eqz') return t ? narrow(cmp.a, K(0)) : narrow(cmp.a, iv(1, U));
    let op = t ? cmp.op : NEG[cmp.op];
    const a = cmp.a, b = cmp.b;
    if (op.endsWith('_s')) { if (!(nonneg(a.v) && nonneg(b.v))) return true; op = op.replace('_s', '_u'); }
    const A = a.v, B = b.v;
    switch (op) {
      case 'i32.eq': { const m = imeet(A, B); return !!m && narrow(a, m) && narrow(b, m); }
      case 'i32.ne': {
        if (isConst(B) && A.lo === B.lo && A.hi > A.lo) return narrow(a, iv(A.lo + 1, A.hi));
        if (isConst(B) && A.hi === B.lo && A.hi > A.lo) return narrow(a, iv(A.lo, A.hi - 1));
        if (isConst(A) && isConst(B) && A.lo === B.lo) return false;
        return true;
      }
      case 'i32.lt_u': return B.hi >= 1 && A.lo + 1 <= U && narrow(a, iv(0, B.hi - 1)) && narrow(b, iv(A.lo + 1, U));
      case 'i32.le_u': return narrow(a, iv(0, B.hi)) && narrow(b, iv(A.lo, U));
      case 'i32.gt_u': return B.lo + 1 <= U && A.hi >= 1 && narrow(a, iv(B.lo + 1, U)) && narrow(b, iv(0, A.hi - 1));
      case 'i32.ge_u': return narrow(a, iv(B.lo, U)) && narrow(b, iv(0, A.hi));
    }
    return true;
  };
  const ok = c.cmp ? apply(c.cmp, truth) : narrow(c, truth ? iv(1, U) : K(0));
  return ok ? S : null;
}

/* ---------- the verifier ---------- */
class Reject extends Error { constructor(msg, pc) { super(msg); this.name = 'Rejected'; this.pc = pc; } }
const within = (lo, hi, names) => names.find((r) => lo >= REGION[r][0] && hi <= REGION[r][1]);

function verify(bytes, { links = true, loops = 'unroll', trace = false, bug = null, limits = LIMITS } = {}) {
  const mod = bytes.funcs ? bytes : decode(bytes);
  const out = { ok: false, error: null, pc: null, work: 0, states: [], trace: [], loops: {}, result: null, mod, opts: { links, loops, bug } };
  try {
    const v = validate(mod); if (!v.ok) throw new Reject(`invalid module: ${v.error}`);
    if (mod.globals.length) throw new Reject('the dialect has no globals');
    if (mod.funcs.length !== 1) throw new Reject('an extension is one function');
    const ex = mod.exports.find((e) => e.kind === 'func' && e.name === 'run');
    if (!ex) throw new Reject('an extension exports run(len) → i32');
    const ty = mod.typeOfFunc(ex.index);
    if (ty.params.length !== 1 || ty.results.length !== 1) throw new Reject('run takes one parameter, len, and returns one value');
    for (const im of mod.imports) if (im.module !== 'sieve' || !HELPERS[im.name]) throw new Reject(`import ${im.module}.${im.name} is not a Sieve helper`);
    if (!mod.memory) throw new Reject('an extension declares one memory, which the kernel provides');
    const f = mod.funcs[0], code = f.code;
    const S0 = { locals: [iv(0, LEN), ...f.locals.map(() => K(0))], stack: [] };
    const labels = [];
    const visit = (pc, S, note) => {
      if (++out.work > limits.work) throw new Reject(`the program is too complex: more than ${limits.work.toLocaleString('en-US')} instructions analysed`, pc);
      out.states[pc] = sjoin(out.states[pc], S);
      if (trace) out.trace.push({ pc, state: clone(S), note });
    };
    const pop = (S) => S.stack.pop();
    const branchState = (S, L) => ({ locals: S.locals.slice(), stack: [...S.stack.slice(0, L.height), ...S.stack.slice(S.stack.length - L.arity)] });
    const toLabel = (S, depth, pc) => {
      if (!S) return;
      if (depth === labels.length) { out.result = ijoin(out.result, S.stack[S.stack.length - 1].v); return; }   // a branch to the function's label returns
      const L = labels[labels.length - 1 - depth];
      L.pending = sjoin(L.pending, branchState(S, L));
    };
    const access = (op, pc, addr, offset, width, write) => {
      const lo = addr.lo + offset, hi = addr.hi + offset + width;
      const ok = within(lo, hi, write ? ['scratch'] : ['view', 'scratch']);
      if (!ok) throw new Reject(`${op} at ${lo}…${hi - 1} is outside ${write ? 'the scratch area (1024…1535)' : 'the view (0…127) and the scratch area (1024…1535)'}`, pc);
    };
    // run the instructions from pc to end (exclusive); returns the state that falls through to end
    function exec(pc, end, S) {
      while (pc < end) {
        if (!S) return null;
        const ins = code[pc], op = ins.op;
        visit(pc, S);
        S = clone(S);
        if (op === 'block' || op === 'if') {
          let Sin = S, Sf = null;
          if (op === 'if') { const c = pop(S); Sin = refine(S, c, true); Sf = refine(S, c, false); }
          const L = { kind: op, height: S.stack.length, arity: ins.result.length, pending: null, pc };
          labels.push(L);
          let thenOut, elseOut;
          if (op === 'if' && ins.else !== undefined) { thenOut = exec(pc + 1, ins.else, Sin); if (thenOut) visit(ins.else, thenOut, 'else'); elseOut = exec(ins.else + 1, ins.endAt, Sf); }
          else { thenOut = exec(pc + 1, ins.endAt, Sin); elseOut = op === 'if' ? Sf : null; }
          labels.pop();
          S = sjoin(sjoin(thenOut, elseOut), L.pending);
          if (S) visit(ins.endAt, S, 'join');
          pc = ins.endAt + 1; continue;
        }
        if (op === 'loop') {
          const L = { kind: 'loop', height: S.stack.length, arity: 0, pending: null, pc };
          labels.push(L);
          let head = S, exits = null, heads = [], n = 0; const seen = new Set();
          for (;;) {
            if (n === 0) heads.push(head); L.pending = null; n++;
            if (trace) out.trace.push({ pc, state: clone(head), note: `loop head, ${loops === 'unroll' ? 'iteration' : 'pass'} ${n}` });
            const fall = exec(pc + 1, ins.endAt, head);
            const back = L.pending;
            if (loops === 'unroll') {
              exits = sjoin(exits, fall);
              if (!back) break;                                   // no path goes round again: the loop ends
              // a state at the head contained in an earlier one would go round forever in the analysis: reject. The
              // check is exact against every earlier head, and by containment against the last eight.
              const key = stateKey(back);
              if (seen.has(key) || heads.slice(-8).some((h) => sleq(back, h))) throw new Reject('the loop may never end: its state at the loop head repeats', pc);
              seen.add(key);
              if (n >= limits.iterations) throw new Reject(`the loop is too long to follow: more than ${limits.iterations} iterations`, pc);
              heads.push(back); if (heads.length > 8) heads.shift();
              head = back;
            } else {
              const next = sjoin(S, back);
              if (sleq(next, head)) { exits = fall; break; }      // a fixpoint: the facts at the head hold on every iteration
              head = n >= 2 ? swiden(head, next) : sjoin(head, next);
              if (trace) out.trace.push({ pc, state: clone(head), note: n >= 2 ? 'widen' : 'join' });
            }
          }
          labels.pop();
          out.loops[pc] = { passes: n, bounded: loops === 'unroll' };
          S = exits; if (S) visit(ins.endAt, S, 'exit');
          pc = ins.endAt + 1; continue;
        }
        if (op === 'br') { toLabel(S, ins.imm, pc); return null; }
        if (op === 'br_if') { const c = pop(S); toLabel(refine(S, c, true), ins.imm, pc); S = refine(S, c, false); pc++; continue; }
        if (op === 'return') { out.result = ijoin(out.result, S.stack[S.stack.length - 1].v); return null; }
        step(S, ins, pc);
        pc++;
      }
      return S;
    }
    function step(S, ins, pc) {
      const op = ins.op;
      if (op === 'i32.const') S.stack.push(entry(K(ins.imm)));
      else if (op === 'local.get') S.stack.push(entry(S.locals[ins.imm], [{ l: ins.imm, d: 0 }]));
      else if (op === 'local.set') { const e = pop(S); S.locals[ins.imm] = e.v; unlink(S, ins.imm); }
      else if (op === 'local.tee') { const e = pop(S); S.locals[ins.imm] = e.v; unlink(S, ins.imm); S.stack.push(entry(e.v, [...e.links.filter((x) => x.l !== ins.imm), { l: ins.imm, d: 0 }], e.cmp)); }
      else if (op in UNARY) { const a = pop(S); S.stack.push(entry(UNARY[op](a.v), [], op === 'i32.eqz' ? { op: 'eqz', a } : null)); }
      else if (CMPS.has(op)) { const b = pop(S), a = pop(S); S.stack.push(entry(binop(op, a.v, b.v), [], { op, a, b })); }
      else if (op === 'i32.and' || op === 'i32.or') {
        const b = pop(S), a = pop(S), v = binop(op, a.v, b.v, bug);
        const both = a.v.hi <= 1 && b.v.hi <= 1 && (a.cmp || b.cmp);
        S.stack.push(entry(v, [], both ? { op: op === 'i32.and' ? 'and' : 'or', parts: [a.cmp || { op: 'i32.ne', a, b: entry(K(0)) }, b.cmp || { op: 'i32.ne', a: b, b: entry(K(0)) }] } : null));
      } else if (op.startsWith('i32.div') || op.startsWith('i32.rem')) {
        const b = pop(S), a = pop(S);
        if (b.v.lo === 0) throw new Reject(`${op}: the divisor may be 0`, pc);
        if (op.endsWith('_s') && !(nonneg(a.v) && nonneg(b.v))) throw new Reject(`${op}: the operands may be negative`, pc);
        S.stack.push(entry(binop(op, a.v, b.v)));
      } else if (/^i32\.(add|sub|mul|xor|shl|shr_u|shr_s|rotl|rotr)$/.test(op)) {
        const b = pop(S), a = pop(S), v = binop(op, a.v, b.v, bug);
        // the precision fix: x + c and x − c stay linked to x when no value of x can wrap around
        let lk = [];
        if (links && (op === 'i32.add' || op === 'i32.sub')) {
          const [x, c, sign] = isConst(b.v) ? [a, b.v.lo, op === 'i32.add' ? 1 : -1] : op === 'i32.add' && isConst(a.v) ? [b, a.v.lo, 1] : [null];
          if (x && v !== TOP && (sign > 0 ? x.v.hi + c <= U : x.v.lo - c >= 0)) lk = x.links.map(({ l, d }) => ({ l, d: d + sign * c }));
        }
        S.stack.push(entry(v, lk));
      } else if (op in LOADS) { const a = pop(S); access(op, pc, a.v, ins.offset, LOADS[op][0], false); S.stack.push(entry(LOADS[op][1])); }
      else if (op in STORES) { pop(S); const a = pop(S); access(op, pc, a.v, ins.offset, STORES[op], true); }
      else if (op === 'drop') pop(S);
      else if (op === 'select') { const c = pop(S), b = pop(S), a = pop(S); S.stack.push(entry(c.v.lo > 0 ? a.v : c.v.hi === 0 ? b.v : ijoin(a.v, b.v))); }
      else if (op === 'nop') {}
      else if (op === 'call') {
        const im = mod.imports[ins.imm]; if (!im) throw new Reject('calls between functions are not in the dialect', pc);
        const h = HELPERS[im.name], args = S.stack.splice(S.stack.length - h.params, h.params);
        if (h.check === 'emit') { const [p, n] = args.map((e) => e.v); const lo = p.lo, hi = p.hi + n.hi; if (!within(lo, hi, ['scratch'])) throw new Reject(`emit(${show(p)}, ${show(n)}) may copy ${lo}…${hi - 1}, outside the scratch area (1024…1535)`, pc); }
        if (h.result) S.stack.push(entry(TOP));
      } else if (op === 'end') {}
      else throw new Reject(`${op} is not in Sieve's dialect`, pc);
    }
    const last = exec(0, code.length - 1, S0);
    if (last) { visit(code.length - 1, last, 'return'); out.result = ijoin(out.result, last.stack[last.stack.length - 1].v); }
    out.ok = true;
  } catch (e) {
    if (!(e instanceof Reject)) throw e;
    out.error = e.message; out.pc = e.pc ?? null;
    if (trace) out.trace.push({ pc: e.pc ?? 0, state: null, note: 'reject' });
  }
  return out;
}

/* ---------- the kernel: load, verify, run ---------- */
class Sieve {
  constructor({ links = true, loops = 'unroll', bug = null, fuel = 100000 } = {}) {
    this.opts = { links, loops, bug }; this.fuel = fuel;
    this.ring = new Uint8Array(REGION.kernel[1] - REGION.kernel[0]); this.seen = 0;
    this.extensions = []; this.refused = [];
  }
  // Verify an extension and, if it is accepted, instantiate it on the teaching machine and on the browser's engine
  // (whose compiler plays the part of eBPF's JIT). unchecked: true skips the verifier, to show what it prevents.
  load(src, { name = 'ext', unchecked = false } = {}) {
    const bytes = typeof src === 'string' ? wat(src) : src;
    const report = unchecked ? { ok: true, work: 0, loops: {}, unchecked: true } : verify(bytes, this.opts);
    if (!report.ok) { this.refused.push({ name, report }); const e = new Reject(`${name}: rejected: ${report.error}`, report.pc); e.report = report; throw e; }
    const ext = new Extension(this, name, bytes, report, src);
    this.extensions.push(ext); return ext;
  }
  // the kernel keeps the views of the last RING messages in each extension's memory, at 128…1023
  remember(view) { const slot = this.seen++ % RING; const b = new Uint8Array(128); writeView(b, view); this.ring.set(b, slot * 128); }
  // Install every loaded extension as a tap of a kernel with Chapter 11's tap interface (lib/filter11.js Tapped),
  // and one last tap that records each message in the ring after the extensions have seen it.
  tapInto(kernel) {
    const taps = this.extensions.map((ext) => ({ ext, tap: kernel.tap({ filter: ext }) }));
    kernel.tap({ filter: { match: (view) => { this.remember(view); return { verdict: 0, steps: 0 }; } } });
    return taps;
  }
}
function writeView(mem, view) {
  const dv = new DataView(mem.buffer, mem.byteOffset, mem.byteLength), n = Math.min(view.len, LEN);
  dv.setInt32(0, view.from, true); dv.setInt32(4, view.to, true); dv.setInt32(8, view.op, true); dv.setInt32(12, n, true);
  mem.fill(0, 16, 128); mem.set(view.payload.subarray(0, n), 16);
  return n;
}
class Extension {
  constructor(kernel, name, bytes, report, src) {
    this.kernel = kernel; this.name = name; this.bytes = bytes; this.report = report; this.src = src;
    this.map = new Int32Array(16); this.out = [];
    this.mod = decode(bytes);
    this.m = new Machine(this.mod, Extension.helpers(this.map, this.out, () => this.m.memory), { fuel: Infinity });
  }
  static helpers(map, out, mem) {
    const idx = (k) => (k >>> 0 < 16 ? k >>> 0 : -1);
    return { sieve: {
      map_get: (k) => (idx(k) < 0 ? 0 : map[idx(k)]),
      map_add: (k, d) => { if (idx(k) >= 0) map[idx(k)] = (map[idx(k)] + d) | 0; },
      emit: (p, n) => { out.push(...mem().slice(p >>> 0, (p >>> 0) + (n >>> 0))); },
    } };
  }
  // the kernel writes the view at 0, its ring of earlier messages at 128, and clears the scratch area
  prepare(mem, view) { const n = writeView(mem.subarray(0, 128), view); mem.set(this.kernel.ring, 128); mem.fill(0, 1024, 1536); return n; }
  // the tap interface of lib/filter11.js: run the extension on one message
  match(view, { trace = false } = {}) {
    if (this.cancelled) return { verdict: 0, steps: 0, events: [], cancelled: true };
    const m = this.m, n = this.prepare(m.memory, view);
    m.stack.length = 0;
    const s0 = m.counters.steps, events = [];
    m.opts.fuel = Object.values(this.report.loops || {}).some((l) => !l.bounded) ? m.counters.steps + this.kernel.fuel : undefined;
    m.call('run', [n]);
    while (m.running) { const e = m.step(); if (trace) events.push({ ...e, stack: m.stack.slice(), locals: m.frames.length ? m.frames[m.frames.length - 1].locals.slice() : [] }); }
    if (m.status === 'out of fuel') {   // a loop the verifier could not bound ran too long: the kernel cancels the extension
      this.cancelled = true; m.frames.length = 0; m.stack.length = 0; m.status = 'idle';
      return { verdict: 0, steps: m.counters.steps - s0, events, cancelled: true };
    }
    if (m.status !== 'done') throw new Error(`${this.name}: ${m.status}: ${m.trapped && m.trapped.message}`);
    return { verdict: m.result, steps: m.counters.steps - s0, events };
  }
  // the same extension on the browser's engine, whose compiler plays the part of eBPF's JIT, with its own map
  native(view) {
    if (!this.n) {
      if (typeof this.src !== 'string') throw new Error('native: the extension was loaded from bytes');
      const nmap = new Int32Array(16), nout = [];
      const mod = new WebAssembly.Module(wat(this.src.replace('(memory 1)', '(memory (export "mem") 1)')));
      let inst = null; inst = new WebAssembly.Instance(mod, Extension.helpers(nmap, nout, () => new Uint8Array(inst.exports.mem.buffer)));
      this.n = { inst, map: nmap, out: nout };
    }
    const mem = new Uint8Array(this.n.inst.exports.mem.buffer), n = this.prepare(mem, view);
    return this.n.inst.exports.run(n);
  }
}

// Run Chapter 8's OS-4 system (the workload of lib/filter11.js) with every extension of `sieve` installed as a tap.
// It needs lib/filter11.js and lib/programs-08.js, so it is loaded only when called.
function onBus(sieve, { lines = 10, len = 20, attacker = false } = {}) {
  const F = require('book:lib/filter11'), P = require('book:lib/programs-08');
  const k = new F.Tapped({ fuel: 5000000 });
  k.endpoint('console', P.CONSOLE); k.endpoint('files', P.FILES); k.endpoint('tap', null);
  k.spawn('console', P.consoleServer, { handles: [['console', 'serve']], devices: ['console'] });
  k.spawn('files', P.fileServer, { handles: [['files', 'serve']] });
  const taps = sieve.tapInto(k);
  for (const name of ['motd', 'notes', 'nothing']) k.spawn(`cat ${name}`, P.cat4(name), { handles: ['console', 'files'] });
  k.spawn('lines', P.lines({ mode: 'call', n: lines, len }), { handles: ['console'] });
  k.spawn('hello', P.hello4, { handles: ['console'] });
  if (attacker) k.spawn('attacker', require('book:lib/programs-12').attacker, { handles: ['console'] });
  const run = k.run();
  return { run, views: k.views, taps: taps.map(({ ext, tap }) => ({ name: ext.name, runs: tap.runs, steps: tap.steps, matches: tap.matches, map: Array.from(ext.map), out: ext.out.slice(), cancelled: !!ext.cancelled })) };
}

// A check in the manner of state embedding (Sun and Su, 2024): run an accepted extension on messages and require
// every concrete value of every local and stack slot, before every instruction, to lie in the interval the verifier
// computed for that instruction, and every memory access to lie in a region the extension may use.
function audit(ext, views) {
  const states = verify(ext.bytes, ext.kernel.opts).states, viol = []; let checked = 0;
  for (const [vi, view] of views.entries()) {
    const r = ext.match(view, { trace: true });
    let before = { locals: [Math.min(view.len, LEN), ...ext.mod.funcs[0].locals.map(() => 0)], stack: [] };
    for (const e of r.events) {
      const S = states[e.pc];
      const check = (where, i, x, a) => { checked++; if (!a || (x >>> 0) < a.lo || (x >>> 0) > a.hi) viol.push({ view: vi, pc: e.pc, op: e.op, where, i, value: x >>> 0, interval: show(a) }); };
      if (!S) viol.push({ view: vi, pc: e.pc, op: e.op, where: 'unreachable', value: null, interval: '⊥' });
      else { before.locals.forEach((x, i) => check('local', i, x, S.locals[i])); before.stack.forEach((x, i) => check('stack', i, x, S.stack[i] && S.stack[i].v)); }
      if (e.mem) { const lo = e.mem.at, hi = lo + e.mem.width; if (!within(lo, hi, e.mem.kind === 'store' ? ['scratch'] : ['view', 'scratch'])) viol.push({ view: vi, pc: e.pc, op: e.op, where: 'memory', value: lo, interval: e.mem.kind === 'store' ? 'scratch' : 'view or scratch' }); }
      before = { locals: e.locals, stack: e.stack };
    }
  }
  return { checked, violations: viol };
}

module.exports = { onBus, audit, within, verify, Sieve, Extension, Reject, REGION, LEN, RING, LIMITS, HELPERS, TOP, iv, K, ijoin, imeet, ileq, iwiden, binop, UNARY, refine, show, sjoin, sleq, writeView };
