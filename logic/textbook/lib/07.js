// lib/07.js: compiled unification (Chapter 7). Chapter 8 extends the instructions, the compiler and the machine.
// Lines ending in //# serve the figures or a case that the text only mentions; the listings leave them out.
const Wam = (() => {
'use strict';
const { REF, STR, LIS, FUN, TXT, cell, tagOf, valueOf, symbols, intern, Memory } = Cells;
const { con, cmp } = L;

/* ---- one clause head, worked out by hand ---- */
//@region wam-push
function push(mem, c) {               // write one more cell at the top of the heap
  const a = mem.reserve(1);
  mem.cells[a] = c;
}

function fresh(mem) {               // a new unbound variable at the top of the heap
  const a = mem.reserve(1);
  return mem.cells[a] = cell(REF, a);
}
//@end

//@region wam-byhand
function appendHead(mem, g1, g2, g3) {  // unify a goal with append([H|T], L, [H|R])
  let h, t, l, r;

  let c = mem.deref(g1);                  // the first argument against [H|T]
  if (tagOf(c) === LIS) {                 //   a pair is there: take its two parts
    h = mem.cells[valueOf(c)];
    t = mem.cells[valueOf(c) + 1];
  } else if (tagOf(c) === REF) {          //   unbound: build the pair
    mem.bind(c, cell(LIS, mem.top));
    h = fresh(mem);
    t = fresh(mem);
  } else return false;

  l = g2;                                 // the second argument against L

  c = mem.deref(g3);                      // the third argument against [H|R]
  if (tagOf(c) === LIS) {
    if (!mem.unify(h, mem.cells[valueOf(c)])) return false;
    r = mem.cells[valueOf(c) + 1];
  } else if (tagOf(c) === REF) {
    mem.bind(c, cell(LIS, mem.top));
    push(mem, h);
    r = fresh(mem);
  } else return false;

  return { h, t, l, r };                  // the values that the body will need
}
//@end

/* ---- the machine ---- */
class Machine {
  constructor(mem = new Memory()) {
    this.mem = mem;                    // the heap and the trail of Chapter 6
    this.x = [];                       // the registers, from x[1]; each holds one cell
    this.mode = 'read';                // or 'write'
    this.s = 0;                        // in read mode: the address of the next argument
    this.code = []; this.p = 0;        // the instructions, and the number of the next one
  }

  //@region wam-run
  run(code) {                          // false as soon as one instruction fails
    this.code = code;
    this.p = 0;
    while (this.p < this.code.length) if (!this.step()) return false;
    return true;
  }

  step() {
    const [op, a, b] = this.code[this.p++];
    return this[op](a, b);             // the method that has the instruction's name
  }
  //@end

  //@region wam-constant
  get_constant(c, i) {                 // argument i has to be the constant c
    const y = this.mem.deref(this.x[i]);
    if (tagOf(y) === REF) this.mem.bind(y, c);
    else if (y !== c) return false;
    return true;
  }
  //@end

  //@region wam-open
  get_list(i) {                        // argument i has to be a pair of a list
    const mem = this.mem, y = mem.deref(this.x[i]);
    if (tagOf(y) === REF) {            // unbound: build the pair
      mem.bind(y, cell(LIS, mem.top));
      this.mode = 'write';
    } else if (tagOf(y) === LIS) {
      this.s = valueOf(y);             // there is one: look at its two parts
      this.mode = 'read';
    } else if (tagOf(y) === TXT) { this.s = unpack(mem, y); this.mode = 'read';                              //#
    } else return false;
    return true;
  }

  get_structure(f, i) {                // the same for a term with functor f
    const mem = this.mem, y = mem.deref(this.x[i]);
    if (tagOf(y) === REF) {
      mem.bind(y, cell(STR, mem.top));
      push(mem, f);                    // its functor cell comes first
      this.mode = 'write';
    } else if (tagOf(y) === STR && mem.cells[valueOf(y)] === f) {
      this.s = valueOf(y) + 1;         // the arguments follow the functor cell
      this.mode = 'read';
    } else return false;
    return true;
  }
  //@end

  //@region wam-unify
  unify_variable(n) {                  // a variable that occurs for the first time
    if (this.mode === 'read') this.x[n] = this.mem.cells[this.s++];
    else this.x[n] = fresh(this.mem);
    return true;
  }

  unify_value(n) {                     // a variable that has a value already
    if (this.mode === 'read')
      return this.mem.unify(this.x[n], this.mem.cells[this.s++]);
    push(this.mem, this.x[n]);
    return true;
  }

  unify_constant(c) {
    if (this.mode === 'write') push(this.mem, c);
    else {
      const y = this.mem.deref(this.mem.cells[this.s++]);
      if (tagOf(y) === REF) this.mem.bind(y, c);
      else if (y !== c) return false;
    }
    return true;
  }
  //@end

  //@region wam-variable
  get_variable(n, i) {                 // first occurrence: take the argument
    this.x[n] = this.x[i];
    return true;
  }

  get_value(n, i) {               // later occurrence: both sides are known only now
    return this.mem.unify(this.x[n], this.x[i]);
  }
  //@end

  //@region wam-void
  unify_void(n) {                      // n arguments that nobody will ask for
    if (this.mode === 'read') this.s += n;
    else for (let k = 0; k < n; k++) fresh(this.mem);
    return true;
  }
  //@end

  //@region wam-put
  put_constant(c, i) { this.x[i] = c; return true; }

  put_variable(n, i) {               // first occurrence: a new variable on the heap
    this.x[n] = this.x[i] = fresh(this.mem);
    return true;
  }

  put_value(n, i) { this.x[i] = this.x[n]; return true; }

  put_structure(f, i) {                // the arguments follow, in write mode
    this.x[i] = cell(STR, this.mem.top);
    push(this.mem, f);
    this.mode = 'write';
    return true;
  }

  put_list(i) {
    this.x[i] = cell(LIS, this.mem.top);
    this.mode = 'write';
    return true;
  }
  //@end
}
// One character of packed text (§6.11) becomes an ordinary pair, so that read mode finds two cells next to each other.
const unpack = (mem, y) => { const head = mem.first(y), tail = mem.rest(y), a = mem.reserve(2); mem.cells[a] = head; mem.cells[a + 1] = tail; return a; };

/* ---- the compiler ---- */
const scratch = new Memory();
const constantOf = (t) => { scratch.top = 0; return scratch.constant(t.value); };
const functorOf = (t) => cell(FUN, intern(t.name, t.args.length));
const isPair = (t) => t.name === '.' && t.args.length === 2;
const look = (t) => {                      // the term, dereferenced; a number that does not fit into a cell becomes its block (§6.4)
  t = L.deref(t); if (t.type !== 'con' || typeof t.value === 'string') return t;
  const c = constantOf(t); if (tagOf(c) !== STR) return t;
  const { name, arity } = symbols[valueOf(scratch.cells[0])]; return cmp(name, ...Array.from({ length: arity }, (_, i) => con(valueOf(scratch.cells[1 + i]))));
};

//@region wam-flatten
function flatten(args) {   // one line for each argument and each term inside a term
  const lines = args.map((t, i) => ({ reg: i + 1, term: look(t) }));
  let next = args.length + 1;                         // the first free register
  for (const line of lines) {                         // the list grows as we go
    if (line.term.type !== 'cmp') continue;
    line.parts = line.term.args.map((t) => {
      t = look(t);
      if (t.type !== 'cmp') return t;
      lines.push({ reg: next, term: t });             // its line comes later
      return { reg: next++ };                         // here, only its register
    });
  }
  return { lines, next };
}
//@end

//@region wam-translate
function translate(family, lines, next) {  // family: 'get' for a head, 'put' for a goal
  const code = [], at = new Map();   // at: the register of each variable met so far
  const from = [], inside = new Map(lines.map((l) => [l.reg, l.term]));                                      //#
  const variable = (kind, v, ...arg) => {
    if (at.has(v)) return [`${kind}_value`, at.get(v), ...arg];
    at.set(v, next);
    return [`${kind}_variable`, next++, ...arg];
  };
  for (const { reg, term, parts } of lines) {
    from.push(term, ...(parts || []).map((t) => t.reg ? inside.get(t.reg) : t));                             //#
    if (term.type === 'var') code.push(variable(family, term, reg));
    else if (term.type === 'con') code.push([`${family}_constant`, constantOf(term), reg]);
    else if (isPair(term)) code.push([`${family}_list`, reg]);
    else code.push([`${family}_structure`, functorOf(term), reg]);
    for (const t of parts || []) {
      if (t.reg) code.push([family === 'get' ? 'unify_variable' : 'unify_value', t.reg]);
      else if (t.type === 'var') code.push(variable('unify', t));
      else code.push(['unify_constant', constantOf(t)]);
    }
  }
  if (from) return { code, at, from };                                                                       //#
  return { code, at };
}
//@end

//@region wam-compile
function compileHead(head) {             // what the clause does: outer terms first
  const { lines, next } = flatten(argsOf(head));
  return translate('get', lines, next);
}

function compileGoal(goal) {             // what the caller does: inner terms first
  const args = argsOf(goal), { lines, next } = flatten(args);
  const inner = lines.slice(args.length).reverse();
  return translate('put', [...inner, ...lines.slice(0, args.length)], next);
}
//@end
function argsOf(t) { t = L.deref(t); return t.type === 'cmp' ? t.args : []; }

/* ---- operands: r a register that is read, w one that is written, c a constant, f a functor, n a number ---- */
const OPERANDS = { get_constant: 'cr', get_structure: 'fr', get_list: 'r', get_variable: 'wr', get_value: 'rr', unify_variable: 'w', unify_value: 'r', unify_constant: 'c', unify_void: 'n', put_constant: 'cw', put_variable: 'ww', put_value: 'rw', put_structure: 'fw', put_list: 'w' };
const registerName = (n, arity) => `${n <= arity ? 'A' : 'X'}${n}`;
const constantText = (c) => scratch.show(c);
const functorText = (f) => { const { name, arity } = symbols[valueOf(f)]; return `${name}/${arity}`; };
const operandText = (kind, v, arity) => kind === 'c' ? constantText(v) : kind === 'f' ? functorText(v) : kind === 'n' ? String(v) : registerName(v, arity);
const showInstruction = ([op, ...v], arity) => `${op} ${v.map((x, i) => operandText(OPERANDS[op][i], x, arity)).join(', ')}`;
function disassemble(code, arity, { from, numbers } = {}) {       // from: the terms, for a comment on every line
  const text = code.map((ins) => showInstruction(ins, arity)), w = Math.max(...text.map((t) => t.length)) + 3;
  return text.map((t, k) => (numbers ? String(k + 1).padStart(2) + '  ' : '') + (from && from[k] ? t.padEnd(w) + '% ' + L.show(from[k], { deref: false }) : t)).join('\n');
}

function assemble(text, arity) {           // the way back; one instruction a line, % begins a comment
  const code = []; text.split('\n').forEach((line, i) => {
    const s = line.replace(/%.*$/, '').trim(); if (!s) return; const fail = (m) => { const e = new Error(m); e.line = i + 1; throw e; };
    const m = s.match(/^([a-z]+(?:_[a-z]+)*)\s*(.*)$/); if (!m || !OPERANDS[m[1]]) fail(`there is no instruction ${m ? m[1] : s}`);
    const kinds = OPERANDS[m[1]], parts = m[2] ? splitOperands(m[2]) : []; if (parts.length !== kinds.length) fail(`${m[1]} has ${kinds.length} operand${kinds.length > 1 ? 's' : ''}, and this line has ${parts.length}`);
    code.push([m[1], ...parts.map((q, j) => {
      const k = kinds[j]; if (k === 'r' || k === 'w') { const g = q.match(/^([AX])(\d+)$/); if (!g || +g[2] < 1 || +g[2] > 99) fail(`${q} is not a register. Registers are written A1, X4`); if ((g[1] === 'A') !== (+g[2] <= arity)) fail(`the registers from 1 to ${arity} are written A, the others X: ${registerName(+g[2], arity)}, not ${q}`); return +g[2]; }
      if (k === 'n') { if (!/^[1-9]\d?$/.test(q)) fail(`${q} is not a number of arguments`); return +q; }
      if (k === 'f') { const g = q.match(/^(.+)\/([1-9]\d?)$/); if (!g) fail(`${q} is not a functor. Functors are written date/2`); return cell(FUN, intern(g[1].replace(/^'(.*)'$/, '$1'), +g[2])); }
      let t; try { t = L.parseTerm(q).term; } catch (e) { fail(e.message); } if (t.type !== 'con') fail(`${q} is not a constant`); const c = constantOf(t); if (tagOf(c) === STR) fail(`${q} does not fit into one cell`); return c;
    })]);
  }); return code;
}
const splitOperands = (s) => { const out = ['']; let q = false; for (const ch of s) { if (ch === "'") q = !q; if (ch === ',' && !q) out.push(''); else out[out.length - 1] += ch; } return out.map((x) => x.trim()); };

/* ---- what is wrong with a piece of code, found without running it: the first fault as a sentence, or null ---- */
function fault(code, arity, side = 'get') {
  const full = new Set(side === 'get' ? Array.from({ length: arity }, (_, i) => i + 1) : []), name = (n) => registerName(n, arity); let left = 0, of = '';
  for (const [k, [op, ...v]] of code.entries()) {
    const line = `Line ${k + 1}, \`${showInstruction(code[k], arity)}\`: `, unify = op.startsWith('unify');
    if (unify && !left) return line + (of ? `all arguments of ${of} have been dealt with.` : 'no compound term has been opened for it.'); if (!unify && left) return line + `${left === 1 ? 'one argument' : left + ' arguments'} of ${of} ${left === 1 ? 'is' : 'are'} still missing, and this instruction leaves the block.`;
    for (const [i, q] of [...OPERANDS[op]].entries()) if (q === 'r' && !full.has(v[i])) return line + `nothing has been put into ${name(v[i])} yet.`;
    [...OPERANDS[op]].forEach((q, i) => { if (q === 'w') full.add(v[i]); }); if (unify) left -= op === 'unify_void' ? v[0] : 1; if (left < 0) return line + `${of} has fewer arguments.`;
    if (/_structure$/.test(op)) { left = symbols[valueOf(v[0])].arity; of = functorText(v[0]); } if (/_list$/.test(op)) { left = 2; of = 'the pair'; }
  }
  if (left) return `The code ends, and ${left === 1 ? 'one argument' : left + ' arguments'} of ${of} ${left === 1 ? 'is' : 'are'} still missing.`;
  if (side === 'put') for (let i = 1; i <= arity; i++) if (!full.has(i)) return `Nothing has been put into ${name(i)}.`; return null;
}

/* ---- fewer registers and fewer instructions, for the code of a head (§7.10) ----
   1. A variable that is an argument itself stays where the caller put it: get_variable goes away.
   2. A variable that is never read again needs no register: unify_void.
   3. A register is free after its last use, and a new value takes the free register with the lowest number.
   keep: variables whose registers are needed after the head, for the body of the clause. */
function tidy({ code, at, from }, arity, keep = []) {
  const same = new Map(), kept = [], where = [];
  code.forEach((ins, k) => { if (ins[0] === 'get_variable') same.set(ins[1], ins[2]); else { kept.push(ins); where.push(from && from[k]); } });
  const old = (n) => same.get(n) ?? n, last = new Map();
  kept.forEach(([op, ...v], k) => [...OPERANDS[op]].forEach((q, i) => { if (q === 'r') last.set(old(v[i]), k); }));
  for (const v of keep) if (at.has(v)) last.set(old(at.get(v)), Infinity);
  const now = new Map(), busy = new Set(), out = [], src = []; for (let i = 1; i <= arity; i++) if (last.has(i)) { now.set(i, i); busy.add(i); }
  kept.forEach(([op, ...v], k) => {
    if (op === 'unify_variable' && !last.has(old(v[0]))) { if (out.length && out.at(-1)[0] === 'unify_void') { out.at(-1)[1]++; return; } out.push(['unify_void', 1]); src.push(where[k]); return; }
    const w = v.map((x, i) => { if (OPERANDS[op][i] !== 'r') return x; const r = now.get(old(x)); if (last.get(old(x)) === k) busy.delete(r); return r; });
    if (op === 'unify_variable') { let r = 1; while (busy.has(r)) r++; busy.add(r); now.set(v[0], r); w[0] = r; }
    out.push([op, ...w]); src.push(where[k]);
  });
  return { code: out, at: new Map([...at].filter(([, n]) => now.has(old(n))).map(([v, n]) => [v, now.get(old(n))])), from: src };
}
const registersUsed = (code) => new Set(code.flatMap(([op, ...v]) => v.filter((_, i) => 'rw'.includes(OPERANDS[op][i])))).size;

/* ---- the head that a piece of code belongs to: run it on arguments that are all unbound, and read what it has built ---- */
function headOf(code, name, arity) {
  const m = new Machine(); for (let i = 1; i <= arity; i++) m.x[i] = fresh(m.mem); const args = m.x.slice(1, arity + 1); if (!m.run(code)) return null;
  const vars = new Map(); return cmp(name, ...args.map((c) => m.mem.read(c, vars)));
}

/* ---- a check of code that is written instruction by instruction: null, or what is wrong with the next one (Interactive 7.4) ---- */
function follow(head) {
  const args = argsOf(head).map(look), n = args.length, holds = new Map(args.map((t, i) => [i + 1, t])), todo = new Set(args.keys().map((i) => i + 1)), home = new Map(), code = []; let open = null;
  const name = (r) => registerName(r, n), txt = (t) => `\`${L.show(t, { deref: false })}\``, ord = (i) => ['first', 'second', 'third', 'fourth', 'fifth'][i], known = (v) => home.get(v), first = (v) => [...known(v)][0];
  const busy = (r) => todo.has(r) ? `${name(r)} still holds a term that the code has not looked at.` : [...home].some(([, s]) => s.has(r) && s.size === 1) ? `${name(r)} holds the value of ${[...home].find(([, s]) => s.has(r))[0].name}. Take another register.` : null;
  const settle = (r, what) => { for (const s of home.values()) s.delete(r); holds.set(r, what); if (what.type === 'var') { if (!home.has(what)) home.set(what, new Set()); home.get(what).add(r); } };
  const variable = (kind, op, r, v, place) => {
    if (known(v)) return op === `${kind}_variable` ? `${v.name} has occurred before, and its value is in ${name(first(v))}. Taking ${place} without a comparison would accept goals that do not fit the head.` : op !== `${kind}_value` ? `The head has the variable ${v.name} here.` : known(v).has(r) ? null : `The value of ${v.name} is in ${name(first(v))}, not in ${name(r)}.`;
    if (op === `${kind}_value`) return `The code has not met ${v.name} before, so there is no value yet to compare with.`; if (op !== `${kind}_variable`) return `The head has the variable ${v.name} here.`; return busy(r);
  };
  const add = (ins) => {
    const [op, a, b] = ins, family = op.split('_')[0]; if (family === 'put') return 'put belongs to the caller. A clause head takes the arguments with get.';
    if (family === 'unify') {
      if (!open) return 'No compound term is open. A unify instruction deals with the next argument of one, so get_structure or get_list has to come first.'; const t = look(open.args[open.i]), place = `the ${ord(open.i)} argument of ${open.name}`; let e = null;
      if (t.type === 'var') e = variable('unify', op, a, t, 'it'); else if (t.type === 'con') e = op !== 'unify_constant' ? `${place[0].toUpperCase() + place.slice(1)} is the constant ${txt(t)}.` : a !== constantOf(t) ? `The head has ${txt(t)} here, not \`${constantText(a)}\`.` : null; else e = op !== 'unify_variable' ? `${place[0].toUpperCase() + place.slice(1)} is ${txt(t)}, a compound term. One cell stands for it, and whatever that cell is, it goes into a register of its own first: unify_variable.` : busy(a); if (e) return e;
      if (t.type === 'var' && !known(t)) settle(a, t); if (t.type === 'cmp') { settle(a, t); todo.add(a); } if (++open.i === open.args.length) open = null; code.push(ins); return null;
    }
    if (open) return `The ${ord(open.i)} argument of ${open.name}, ${txt(open.args[open.i])}, is still missing. Finish the open term before the next get.`; const r = op === 'get_list' ? a : b;
    if (!todo.has(r)) return r <= n && holds.has(r) ? `${name(r)} has been dealt with already.` : holds.has(r) ? `${name(r)} holds a value, not an argument that is still waiting.` : `Nothing has been put into ${name(r)} yet.`; const t = holds.get(r); let e = null;
    if (t.type === 'var') e = variable('get', op, a, t, name(r)); else if (t.type === 'con') e = op !== 'get_constant' ? `${name(r)} has to be the constant ${txt(t)}.` : a !== constantOf(t) ? `The head has ${txt(t)} here, not \`${constantText(a)}\`.` : null; else if (isPair(t)) e = op !== 'get_list' ? `${name(r)} has to be ${txt(t)}, a pair of a list.` : null; else e = op !== 'get_structure' ? `${name(r)} has to be ${txt(t)}, a compound term.` : a !== functorOf(t) ? `The functor of ${txt(t)} is ${functorText(functorOf(t))}, not ${functorText(a)}.` : null; if (e) return e;
    todo.delete(r); if (t.type === 'var' && !known(t)) { settle(a, t); home.get(t).add(r); } if (t.type === 'cmp') open = { name: functorText(functorOf(t)).replace(/^\.\/2$/, 'the pair'), args: t.args, i: 0 }; code.push(ins); return null;
  };
  return { add, code, get open() { return open; }, get todo() { return todo; }, holds: (r) => holds.get(r), get done() { return !open && !todo.size; } };
}

/* ---- a recorded run: the caller's code, then the head's ---- */
const parsed = (x) => typeof x === 'string' ? L.parseTerm(x).term : x;
const sameFunctor = (goal, head) => L.keyOf(L.deref(goal)) === L.keyOf(L.deref(head));
function trace(goalText, headText, { limit = 400, tidied = false, memory, code: own } = {}) {
  const q = L.parseTerm(goalText), goal = q.term, head = parsed(headText); if (!sameFunctor(goal, head)) throw new Error(`The goal has the functor ${L.keyOf(goal)} and the head ${L.keyOf(head)}. A clause is tried only if the two agree.`);
  const n = argsOf(goal).length, caller = compileGoal(goal); let clause = compileHead(head); if (tidied) clause = tidy(clause, n); if (own) clause = { code: own, at: new Map(), from: [] };
  const mem = memory || new Memory(); mem.limit = limit; mem.fuel = 2000; mem.names = new Map(); const m = new Machine(mem), frames = [], filled = new Set(); let args = [], query = [], left = 0;
  const say = (c) => mem.say(c), many = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`, rn = (r) => registerName(r, n);
  const snap = (side, at, text, extra = {}) => frames.push({ side, at, text, mode: m.mode, s: m.s, left, x: m.x.slice(), cells: Array.from(mem.cells.subarray(0, mem.top)), top: mem.top, names: new Map(mem.names), regs: [], hits: [], stale: side === 'head' ? m.x.map((_, i) => i).filter((i) => i > n && !filled.has(i)) : [], ...extra });     // stale: what the caller has left in the other registers
  snap('caller', -1, 'The registers are empty, and nothing is on the heap. The caller begins.', { mode: '' }); let ok = true;
  for (const [side, code, from] of [['caller', caller.code, caller.from], ['head', clause.code, clause.from]]) {
    if (side === 'head') { args = m.x.slice(1, n + 1); query = [...caller.at].map(([v, r]) => [v, m.x[r]]); snap('head', -1, `The arguments are in ${n ? `the registers ${rn(1)}${n > 1 ? ` to ${rn(n)}` : ''}` : 'place'}. Now the head's code runs. The other registers are free for it.`, { mode: '', handover: true }); }
    for (const [k, ins] of code.entries()) {
      const x = m.x.slice(), cells = Array.from(mem.cells.subarray(0, mem.top)), mode = m.mode, s = m.s, top = mem.top, [op, a, b] = ins, bound = mem.binds; ok = m.run([ins]); left = /_structure$/.test(op) ? symbols[valueOf(a)].arity : /_list$/.test(op) ? 2 : op === 'unify_void' ? left - a : op.startsWith('unify') ? left - 1 : 0;
      const regs = Array.from({ length: m.x.length }, (_, i) => i).filter((i) => m.x[i] !== x[i] || ([...OPERANDS[op]].some((q, j) => q === 'w' && ins[j + 1] === i))), hits = []; for (let i = 0; i < mem.top; i++) if (i >= top || mem.cells[i] !== cells[i]) hits.push(i);
      if (/_variable$/.test(op) && from[k]?.type === 'var' && mem.top > top) mem.names.set(top, side === 'head' ? `${from[k].name}_1` : from[k].name);
      const old = hits.filter((i) => i < top), changed = old.map((i) => `cell ${i} becomes ${say(mem.cells[i])}`).join(', '), y = (r) => mem.show(r), src = (r) => { const d = cells.length ? derefIn(cells, x[r]) : x[r]; return say(d); }; let t = '';
      if (op === 'get_constant') t = !ok ? `${rn(b)} leads to ${src(b)}, and that is not ${constantText(a)}.` : mem.binds > bound ? `${rn(b)} leads to an unbound variable, so ${changed}.` : `${rn(b)} leads to ${src(b)}: the same constant. Nothing to do.`;
      else if (op === 'get_structure' || op === 'get_list') { const r = op === 'get_list' ? a : b, want = op === 'get_list' ? 'a pair' : `a term with functor ${functorText(a)}`; t = !ok ? `${rn(r)} leads to ${src(r)}, and that is not ${want}.` : m.mode === 'write' ? `${rn(r)} leads to an unbound variable. It is bound to a new term at the top of the heap: ${changed}. Write mode begins.` : `${rn(r)} leads to ${src(r)}, ${want}. Read mode begins, with the argument in cell ${m.s}.`; }
      else if (op === 'get_variable') t = `The first occurrence: ${rn(a)} takes the content of ${rn(b)}.`;
      else if (op === 'get_value') t = `${rn(a)} and ${rn(b)} are unified by the general function${!ok ? ', and they cannot be made equal' : changed ? `: ${changed}` : '. They were equal already'}.`;
      else if (op === 'unify_variable') t = mode === 'read' ? `Read mode: ${rn(a)} takes the content of cell ${s}. ${left ? `s moves on to ${m.s}.` : 'That was the last argument of this term.'}` : `Write mode: cell ${top} becomes a new unbound variable, and ${rn(a)} refers to it.`;
      else if (op === 'unify_value') t = mode === 'read' ? `Read mode: ${rn(a)} is unified with cell ${s} by the general function${!ok ? ', and they cannot be made equal' : changed ? `: ${changed}` : '. They were equal already'}.` : `Write mode: the content of ${rn(a)} is written to cell ${top}.`;
      else if (op === 'unify_constant') t = mode === 'read' ? !ok ? `Read mode: cell ${s} leads to ${say(derefIn(cells, cells[s]))}, not to ${constantText(a)}.` : changed ? `Read mode: cell ${s} leads to an unbound variable, so ${changed}.` : `Read mode: cell ${s} leads to the same constant. Nothing to do.` : `Write mode: the constant is written to cell ${top}.`;
      else if (op === 'unify_void') t = mode === 'read' ? `Read mode: s moves past ${many(a, 'argument')}. Nobody will ask for ${a === 1 ? 'it' : 'them'}.` : `Write mode: ${many(a, 'new unbound variable')}.`;
      else if (op === 'put_constant') t = `${rn(b)} gets the constant. The heap is not touched.`; else if (op === 'put_variable') t = `A new unbound variable in cell ${top}. ${rn(a)} and ${rn(b)} refer to it.`; else if (op === 'put_value') t = `${rn(b)} gets the content of ${rn(a)}.`;
      else t = `${rn(op === 'put_list' ? a : b)} gets the address of a new ${op === 'put_list' ? 'pair' : 'block'} at the top of the heap. Its arguments follow in write mode.`;
      if (side === 'head') regs.forEach((r) => filled.add(r)); snap(side, k, t, { regs, hits, failed: !ok, read: mode === 'read' && op.startsWith('unify') ? s : undefined, was: mode }); if (!ok) break;
    } if (!ok) break;
  }
  const vars = new Map(), answer = query.filter(([v]) => !v.name.startsWith('_')).map(([v, c]) => [v.name, mem.show(c)]), size = Math.max(...frames.map((f) => f.top)); frames.at(-1).last = ok ? `The head fits${answer.length ? ': ' + answer.map((a) => a[0] === a[1] ? `${a[0]} is still open` : a.join(' = ')).join(', ') : ''}.` : 'The head does not fit this goal.';
  return { goal, head, arity: n, caller, clause, frames, ok, args, answer, mem, size, vars, regs: Math.max(0, ...frames.map((f) => f.x.length - 1)) };
}
const derefIn = (cells, c) => { while (tagOf(c) === REF && cells[valueOf(c)] !== c && cells[valueOf(c)] !== undefined) c = cells[valueOf(c)]; return c; };

/* ---- comparing with the general function: the same goal and head, once copied and unified, once compiled ---- */
function byUnify(goal, head, opts = {}) {
  const mem = new Memory(); Object.assign(mem, { fuel: 1e5 }, opts); const at = new Map(), g = mem.build(goal, at), clause = Cells.store({ head, body: [] }), n = argsOf(goal).length, built = mem.top; if (opts.count) opts.count(mem);
  const base = mem.copy(clause.cells), ok = mem.unify(g, Cells.shift(clause.head, base)), vars = new Map(); mem.written -= built;
  return { ok, mem, written: mem.written, answer: () => mem.read(g, vars) };
}
function byCode(goal, head, opts = {}) {     // opts.code: other code for the head, for example code written by the reader
  const mem = new Memory(); Object.assign(mem, { fuel: 1e5 }, opts); const m = new Machine(mem), n = argsOf(goal).length; m.run(compileGoal(goal).code); const args = m.x.slice(1, n + 1), built = mem.top; if (opts.count) opts.count(mem);
  const code = opts.code || compileHead(head).code, ok = m.run(code), vars = new Map(); mem.written -= built;
  return { ok, mem, code, written: mem.written, answer: () => args.length ? cmp(L.deref(goal).name, ...args.map((c) => mem.read(c, vars))) : goal };
}
// every access to the heap, reading or writing, counted from outside; slow, for small cases only
function accesses(method, goal, head) {
  const n = { reads: 0, writes: 0 }, index = (k) => typeof k === 'string' && /^\d+$/.test(k);
  const r = method(goal, head, { cells: new Int32Array(4096), count: (mem) => { const real = mem.cells; mem.cells = new Proxy(real, { get(t, k) { if (index(k)) n.reads++; return t[k]; }, set(t, k, v) { n.writes++; t[k] = v; return true; } }); } });
  return { ok: r.ok, ...n, total: n.reads + n.writes, written: r.written };
}

/* ---- random goals for a head, and the first one on which code and unify disagree ---- */
const SMALL = [['f', 1], ['g', 2], ['.', 2]];
function randomTerm(r, vars, depth = 3) {
  const p = r(); if (p < .3) return vars[Math.floor(r() * vars.length)]; if (depth === 0 || p < .55) return [con('a'), con('b'), con(1), con('[]')][Math.floor(r() * 4)];
  const [f, n] = SMALL[Math.floor(r() * SMALL.length)]; return cmp(f, ...Array.from({ length: n }, () => randomTerm(r, vars, depth - 1)));
}
function randomGoal(r, head) {               // most of it follows the head, so that many goals fit
  const pool = ['P', 'Q', 'R'].map((v) => L.mkvar(v)), names = new Map(), values = new Map(), way = r();
  const value = (v) => { if (!values.has(v)) values.set(v, randomTerm(r, pool, 1)); return values.get(v); };
  const go = (t, keep) => { t = L.deref(t); const p = r(); if (p < .12 * keep) return pool[Math.floor(r() * 3)]; if (p < .18 * keep) return randomTerm(r, pool, 2); if (t.type === 'var') return way < .5 ? value(t) : r() < .5 ? value(t) : (names.has(t) || names.set(t, L.mkvar(`N${names.size}`)), names.get(t)); return t.type === 'cmp' ? cmp(t.name, ...t.args.map((a) => go(a, keep))) : t; };
  return cmp(L.deref(head).name, ...argsOf(head).map((t) => r() < .2 ? pool[Math.floor(r() * 3)] : go(t, 1)));
}
const cyclic = (x) => { try { return L.hasCycle(x.answer()); } catch { return true; } };
const plainly = (t) => { const vs = L.varsOf(t); return L.show(t, { name: (v) => String.fromCharCode(65 + vs.indexOf(v) % 26) + (vs.indexOf(v) > 25 ? 1 : '') }); };       // variables as A, B, C
function agree(goal, head, code) {           // null, or what the two say
  let a, b; try { a = byUnify(goal, head); if (a.ok && cyclic(a)) return null; } catch { return null; } try { b = byCode(goal, head, code ? { code } : {}); } catch (e) { return { goal, unify: a.ok, code: null, error: e.message }; }
  if (a.ok !== b.ok) return { goal, unify: a.ok, code: b.ok }; if (!a.ok) return null; let t; try { t = b.answer(); } catch (e) { return { goal, unify: true, code: null, error: e.message }; } return L.variant(a.answer(), t) ? null : { goal, unify: true, code: true, want: plainly(a.answer()), got: cyclic(b) ? 'a cyclic term' : plainly(t) };
}
function counterexample(code, head, { tries = 400, seed = 7 } = {}) {
  const r = L.rng(seed), n = argsOf(head).length; let best = null;
  const open = cmp(L.deref(head).name, ...Array.from({ length: n }, (_, i) => L.mkvar(`Z${i + 1}`))), own = L.copy(head); for (const g of n ? [own, open] : []) { const d = agree(g, head, code); if (d) return d; }
  for (let i = 0; i < tries && n; i++) { const d = agree(randomGoal(r, head), head, code); if (d && (!best || L.show(d.goal).length < L.show(best.goal).length)) best = d; } return best;
}

/* ---- the machine of Chapter 6 with one change: facts are not copied, their compiled heads run. For the count in §7.2 and for tests. ---- */
class Facts extends Cells.Machine {
  constructor(clauses, goals, opts) { super(clauses, goals, opts); this.heads = new Map(clauses.map((c, i) => [this.clauses[i], c.body.length ? null : compileHead(c.head).code])); this.unit = new Machine(this.mem); }
  step() {
    const mem = this.mem, goal = mem.deref(mem.first(this.goals)), i = this.candidate(goal, this.from), code = i < 0 ? null : this.heads.get(this.clauses[i]); if (!code) return super.step();
    const rest = mem.rest(this.goals), j = this.candidate(goal, i + 1); if (j >= 0) { const trail = mem.trail.length, top = mem.top; this.choices.push({ goals: this.goals, from: j, trail, top }); mem.old = top; this.saved++; }
    this.attempts++; this.last = this.clauses[i]; const a = valueOf(goal), n = tagOf(goal) === STR ? symbols[valueOf(mem.cells[a])].arity : 0; for (let k = 1; k <= n; k++) this.unit.x[k] = mem.cells[a + k];
    if (!this.unit.run(code)) return this.backtrack(); this.goals = rest; this.from = 0; return true;
  }
}

/* ---- the work of unify on one goal and one copied head, line by line, with a mark on every line whose outcome is the same for every goal (§7.1) ---- */
function workOf(headText) {
  const head = parsed(headText), out = [], ord = ['first', 'second', 'third', 'fourth'], met = new Set(), size = Cells.store({ head, body: [] }).cells.length; const line = (known, text, why, left) => out.push({ known, text, why, left });
  line(true, `Copy the clause head: ${size} cells`, 'The clause is the same for every goal.'); line(true, `Goal and copy: are both compound terms?`, 'The goal\'s name and arity have chosen this clause.'); line(true, `Are the two functors equal? How many arguments?`, `Both are ${L.keyOf(head)}, or this clause would not be tried.`);
  const part = (t, where) => {
    t = look(t); if (t.type === 'con') { line(true, `Clause, ${where}: which cell is it?`, `It is the constant ${L.show(t)}, in every copy.`); line(false, `Goal, ${where}: which cell does it lead to?`, 'Only the goal can tell.'); line(false, `Bind it, go on, or fail?`, 'It depends on the line before.', `${where}: unbound? bind it to ${L.show(t)}. ${L.show(t)}? go on. Anything else? fail.`); return; }
    if (t.type === 'var' && !met.has(t)) { met.add(t); line(true, `Clause, ${where}: is ${t.name} bound?`, `Never. It is new, and nothing has filled it yet.`); line(true, `Which side is bound to the other?`, `${t.name} is. It is younger than the whole goal.`); line(true, `Must the binding of ${t.name} be noted on the trail?`, `No. ${t.name} is younger than every choice point.`); line(false, `Which cell does ${t.name} get?`, 'Only the goal can tell.', `${where}: remember its cell as ${t.name}.`); return; }
    if (t.type === 'var') { line(false, `Clause, ${where}: what does ${t.name} stand for?`, `${t.name} got its value from the goal.`); line(false, `Goal, ${where}: which cell does it lead to?`, 'Only the goal can tell.'); line(false, `Make the two equal, or fail?`, 'Neither side is known in advance.', `${where}: unify it with ${t.name}, by the general function.`); return; }
    line(true, `Clause, ${where}: which cell is it?`, `It is ${isPair(t) ? 'a pair' : `a term with functor ${L.keyOf(t)}`}, in every copy.`); line(false, `Goal, ${where}: which cell does it lead to?`, 'Only the goal can tell.'); line(false, `Bind it, take it apart, or fail?`, 'It depends on the line before.', `${where}: unbound? build ${L.show(t, { deref: false })}. ${isPair(t) ? 'A pair' : L.keyOf(t)}? go on inside. Anything else? fail.`); t.args.forEach((u, i) => part(u, isPair(t) ? ['first item', 'rest'][i] : `argument ${i + 1} of ${t.name}`));
  };
  argsOf(head).forEach((t, i) => part(t, `${ord[i]} argument`)); return out;
}

return { push, fresh, appendHead, Machine, flatten, translate, compileHead, compileGoal, tidy, registersUsed, argsOf, look, constantOf, functorOf, isPair, OPERANDS, registerName, functorText, constantText, showInstruction, disassemble, assemble, fault, headOf, follow, trace, byUnify, byCode, accesses, randomTerm, randomGoal, agree, counterexample, Facts, workOf };
})();
globalThis.Wam = Wam;
