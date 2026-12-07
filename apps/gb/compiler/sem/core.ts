// sem core: the language instruction semantics are written in.
// From: the book's lib/sem/core.js; see NOTICE.
//
// A machine declares its state locations (name -> width in bits) and its bus map (address regions, each with
// an effect class for reads and for writes). An instruction is a template: the fetch of its opcode bytes, then
// a body of statements. Expressions are pure value trees over constants, locations, temporaries and the
// instruction's operand bytes. Statements are ordered, and their order is the instruction's one effect chain:
// every bus access and every internal cycle takes one M-cycle at its position on that chain, so time is the
// position of a statement, and a pass can compute it.
//
//   expression  const(w, v) | loc(name) | tmp(name) | imm(i) | op(kind, args)
//   operations  add sub and or xor not  (width w -> w)     eq ult  (w, w -> 1)
//               ite (1, w, w -> w)   slice(x, lo, w)   concat(hi, lo)   zext(x, w)   sext(x, w)
//   statement   let(t, e)  set(loc, e)  ifetch(i)  load(t, addr)  store(addr, value)  tick(n)  if(c, then, else)
//
// Values are unsigned integers below 2^w, w at most 32. Nothing here knows the SM83.

/** the operations of an `op` expression */
export type OpKind = 'add' | 'sub' | 'and' | 'or' | 'xor' | 'not' | 'eq' | 'ult' | 'ite' | 'slice' | 'concat' | 'zext' | 'sext';

/** an expression: a constant, a location of the machine's state, a temporary, an operand byte, or an operation.
 *  Every expression has its width `w` in bits. Expressions are frozen value trees. */
export type Expr = ConstExpr | LocExpr | TmpExpr | ImmExpr | OpExpr;
export interface ConstExpr { readonly k: 'const'; readonly w: number; readonly v: number }
export interface LocExpr { readonly k: 'loc'; readonly name: string; readonly w: number }
export interface TmpExpr { readonly k: 'tmp'; readonly name: string; readonly w: number }
/** operand byte i of the instruction (ifetch i reads it) */
export interface ImmExpr { readonly k: 'imm'; readonly i: number; readonly w: number }
/** an operation; `slice` has `lo` and `n` (n bits from bit lo), `zext` and `sext` have `n` (the new width) */
export interface OpExpr {
  readonly k: 'op';
  readonly op: OpKind;
  readonly a: readonly Expr[];
  readonly w: number;
  readonly lo?: number;
  readonly n?: number;
}

/** a statement; the order of a body's statements is the instruction's effect chain */
export type Stmt = LetStmt | SetStmt | IfetchStmt | LoadStmt | StoreStmt | TickStmt | IfStmt;
export interface LetStmt { readonly s: 'let'; readonly t: string; readonly e: Expr }
export interface SetStmt { readonly s: 'set'; readonly name: string; readonly e: Expr }
export interface IfetchStmt { readonly s: 'ifetch'; readonly i: number }
export interface LoadStmt { readonly s: 'load'; readonly t: string; readonly a: Expr }
export interface StoreStmt { readonly s: 'store'; readonly a: Expr; readonly v: Expr }
export interface TickStmt { readonly s: 'tick'; readonly n: number }
export interface IfStmt { readonly s: 'if'; readonly c: Expr; readonly then: readonly Stmt[]; readonly else: readonly Stmt[] }

/** the effect class of a bus access (see CLASSES) */
export type EffectClass = 'static' | 'private' | 'shared' | 'device' | 'remap' | 'none';
export interface BusRegion {
  readonly lo: number;
  readonly hi: number;
  readonly name: string;
  readonly read: EffectClass;
  readonly write: EffectClass;
}
export interface MachineSpec {
  name: string;
  /** state location name -> width in bits */
  locations: Record<string, number>;
  /** the bus map: regions in address order, covering 0x0000-0xFFFF */
  bus: BusRegion[];
}
export interface Machine {
  readonly name: string;
  readonly locations: Readonly<Record<string, number>>;
  readonly bus: readonly BusRegion[];
  regionAt(a: number): BusRegion | undefined;
}

/** an instruction (or a machine step, with no fetch): the opcode fetches the decoder reads, then the body */
export interface Template {
  readonly id: string;
  readonly mnemonic: string;
  readonly length: number;
  readonly fetch: readonly IfetchStmt[];
  readonly body: readonly Stmt[];
}

/** what expressions read: the state, the temporaries and the operand bytes */
export interface EvalEnv {
  st: Record<string, number>;
  tmp: Record<string, number>;
  imm: number[];
}
/** what statements run in: an EvalEnv, the instruction's first address and the cycle counter */
export interface ExecEnv extends EvalEnv {
  pc0: number;
  cyc: number;
}
/** the bus as statements see it */
export interface Io {
  read(addr: number, cycle: number, kind: 'fetch' | 'load'): number;
  write(addr: number, value: number, cycle: number): void;
}
/** a compiled body: (st, io, pc0, imm, cyc) -> the cycle counter after it */
export type CompiledStmts = (st: Record<string, number>, io: Io, pc0: number, imm: number[], cyc: number) => number;

/** one timed statement on a path: its id (`body/2/then/0`), its kind, the M-cycle it starts at, its length */
export interface TimedEvent { id: string; kind: string; cycle: number; n: number }
/** one path through a body: the branches taken (T or F per if), its timed statements, its length in M-cycles */
export interface TimedPath { choice: string; events: TimedEvent[]; cycles: number }

/** the statement and expression builder of a machine (`builder(machine)`) */
export interface Builder {
  c(w: number, v: number): ConstExpr;
  loc(name: string): LocExpr;
  tmp(name: string, w: number): TmpExpr;
  imm(i: number): ImmExpr;
  add(x: Expr, y: Expr): OpExpr;
  sub(x: Expr, y: Expr): OpExpr;
  and(x: Expr, y: Expr): OpExpr;
  or(x: Expr, y: Expr): OpExpr;
  xor(x: Expr, y: Expr): OpExpr;
  not(x: Expr): OpExpr;
  eq(x: Expr, y: Expr): OpExpr;
  ult(x: Expr, y: Expr): OpExpr;
  ite(c: Expr, x: Expr, y: Expr): OpExpr;
  slice(x: Expr, lo: number, n: number): Expr;
  concat(hi: Expr, lo: Expr): OpExpr;
  zext(x: Expr, n: number): Expr;
  sext(x: Expr, n: number): Expr;
  let(t: string, e: Expr): LetStmt;
  /** reads temporary t, with the width its let or load gave it */
  t(t: string): TmpExpr;
  set(name: string, e: Expr): SetStmt;
  ifetch(i: number): IfetchStmt;
  load(t: string, addr: Expr): LoadStmt;
  store(addr: Expr, v: Expr): StoreStmt;
  tick(n?: number): TickStmt;
  if(cond: Expr, then: readonly Stmt[], els?: readonly Stmt[]): IfStmt;
  /** forgets the temporaries (between templates) */
  reset(): void;
}

const MAXW = 32;
const mask = (w: number) => (w >= 32 ? 0xffffffff : (1 << w) - 1) >>> 0;

const OPS: Record<OpKind, { arity: number; same?: boolean; w?: number }> = {
  add: { arity: 2, same: true }, sub: { arity: 2, same: true },
  and: { arity: 2, same: true }, or: { arity: 2, same: true }, xor: { arity: 2, same: true },
  not: { arity: 1 }, eq: { arity: 2, same: true, w: 1 }, ult: { arity: 2, same: true, w: 1 },
  ite: { arity: 3 }, slice: { arity: 1 }, concat: { arity: 2 }, zext: { arity: 1 }, sext: { arity: 1 },
};

// Effect classes of a bus access. They say what a later chapter may assume about the access.
//   static   reads memory that does not change while the current mapping holds (ROM): a specializer may fold it
//   private  reads or writes memory only the CPU observes (work RAM, high RAM)
//   shared   memory another component reads on its own clock (video RAM, OAM): the access time is observable
//   device   a hardware register: reading or writing it may act, and the time is observable
//   remap    a write that changes the memory map itself (a bank switch): static reads may change after it
//   none     nothing is there
const CLASSES: readonly EffectClass[] = ['static', 'private', 'shared', 'device', 'remap', 'none'];

function defineMachine({ name, locations, bus }: MachineSpec): Machine {
  for (const [loc, w] of Object.entries(locations)) {
    if (!(w >= 1 && w <= MAXW)) throw new Error(`location ${loc}: width ${w}`);
  }
  let next = 0;
  for (const r of bus) {
    if (r.lo !== next) throw new Error(`bus map: gap or overlap at ${r.lo.toString(16)}`);
    for (const c of [r.read, r.write]) if (!CLASSES.includes(c)) throw new Error(`bus region ${r.name}: class ${c}`);
    next = r.hi + 1;
  }
  if (next !== 0x10000) throw new Error('bus map must cover 16 address bits');
  const regionAt = (a: number) => bus.find((r) => a >= r.lo && a <= r.hi);
  return Object.freeze({ name, locations: Object.freeze({ ...locations }), bus: Object.freeze(bus.map((r) => Object.freeze({ ...r }))), regionAt });
}

// ------------------------------------------------------------------ building expressions and statements
function builder(machine: Machine): Builder {
  const freeze = Object.freeze;
  const width = (e: Expr) => e.w;
  const need = (cond: unknown, msg: string) => { if (!cond) throw new Error(msg); };
  const op = (kind: OpKind, args: Expr[], extra: { lo?: number; n?: number } = {}): OpExpr => {
    const d = OPS[kind];
    need(args.length === d.arity, `${kind}: ${args.length} operands`);
    let w: number;
    // the checks below run before w is used, so lo and n are numbers wherever they matter
    if (kind === 'ite') { need(args[0].w === 1 && args[1].w === args[2].w, 'ite: (1, w, w)'); w = args[1].w; }
    else if (kind === 'slice') { need(extra.lo! >= 0 && extra.lo! + extra.n! <= args[0].w, `slice ${extra.lo}+${extra.n} of ${args[0].w}`); w = extra.n!; }
    else if (kind === 'concat') { w = args[0].w + args[1].w; need(w <= MAXW, 'concat too wide'); }
    else if (kind === 'zext' || kind === 'sext') { need(extra.n! >= args[0].w && extra.n! <= MAXW, `${kind} to ${extra.n}`); w = extra.n!; }
    else { if (d.same) need(args.every((a) => a.w === args[0].w), `${kind}: widths ${args.map(width)}`); w = d.w || args[0].w; }
    return freeze({ k: 'op', op: kind, a: freeze(args.slice()), w, ...extra });
  };
  // the statement members are added below, after `temps`
  const b = {
    c: (w: number, v: number): ConstExpr => { need(w >= 1 && w <= MAXW, `const width ${w}`); return freeze({ k: 'const', w, v: (v & mask(w)) >>> 0 }); },
    loc: (name: string): LocExpr => { const w = machine.locations[name]; need(w, `no location ${name}`); return freeze({ k: 'loc', name, w }); },
    tmp: (name: string, w: number): TmpExpr => freeze({ k: 'tmp', name, w }),
    imm: (i: number): ImmExpr => freeze({ k: 'imm', i, w: 8 }),
    add: (x: Expr, y: Expr) => op('add', [x, y]), sub: (x: Expr, y: Expr) => op('sub', [x, y]),
    and: (x: Expr, y: Expr) => op('and', [x, y]), or: (x: Expr, y: Expr) => op('or', [x, y]), xor: (x: Expr, y: Expr) => op('xor', [x, y]),
    not: (x: Expr) => op('not', [x]), eq: (x: Expr, y: Expr) => op('eq', [x, y]), ult: (x: Expr, y: Expr) => op('ult', [x, y]),
    ite: (c: Expr, x: Expr, y: Expr) => op('ite', [c, x, y]),
    // The builder folds two shapes as it builds them, so listings stay readable: a slice of a slice is one slice,
    // and a slice of a constant is a constant. Neither changes a value.
    slice: (x: Expr, lo: number, n: number): Expr => (x.k === 'op' && x.op === 'slice' ? op('slice', [x.a[0]], { lo: x.lo! + lo, n })
      : x.k === 'const' ? b.c(n, x.v >>> lo) : op('slice', [x], { lo, n })),
    concat: (hi: Expr, lo: Expr) => op('concat', [hi, lo]),
    zext: (x: Expr, n: number): Expr => (x.w === n ? x : op('zext', [x], { n })),
    sext: (x: Expr, n: number): Expr => (x.w === n ? x : op('sext', [x], { n })),
  } as Builder;
  // statements; `let` records the temporary's width so later reads can be typed
  const temps = new Map<string, number>();
  b.let = (t, e) => { temps.set(t, e.w); return freeze({ s: 'let', t, e }); };
  b.t = (t) => { need(temps.has(t), `temporary ${t} read before its let`); return b.tmp(t, temps.get(t)!); };
  b.set = (name, e) => { const w = machine.locations[name]; need(w === e.w, `set ${name}: width ${e.w}, location ${w}`); return freeze({ s: 'set', name, e }); };
  b.ifetch = (i) => freeze({ s: 'ifetch', i });
  b.load = (t, addr) => { need(addr.w === 16, 'load address must be 16 bits'); temps.set(t, 8); return freeze({ s: 'load', t, a: addr }); };
  b.store = (addr, v) => { need(addr.w === 16 && v.w === 8, 'store(16-bit address, 8-bit value)'); return freeze({ s: 'store', a: addr, v }); };
  b.tick = (n = 1) => freeze({ s: 'tick', n });
  b.if = (cond, then, els = []) => { need(cond.w === 1, 'if: condition must be 1 bit'); return freeze({ s: 'if', c: cond, then: freeze(then.slice()), else: freeze(els.slice()) }); };
  b.reset = () => temps.clear();
  return b;
}

// A template: an id, a mnemonic, its length in bytes, the opcode bytes the decoder reads (their ifetches form
// `fetch`), and the body. Statement ids are paths into the template: `body/3`, `body/2/then/0`.
function template({ id, mnemonic, length, fetch, body }: {
  id: string; mnemonic: string; length: number; fetch: readonly IfetchStmt[]; body: readonly Stmt[];
}): Template {
  return Object.freeze({ id, mnemonic, length, fetch: Object.freeze(fetch.slice()), body: Object.freeze(body.slice()) });
}

// ------------------------------------------------------------------ evaluating
function evalExpr(e: Expr, env: EvalEnv): number {
  switch (e.k) {
    case 'const': return e.v;
    case 'loc': return env.st[e.name];
    case 'tmp': return env.tmp[e.name];
    case 'imm': return env.imm[e.i];
  }
  const a = e.a, m = mask(e.w);
  switch (e.op) {
    case 'add': return ((evalExpr(a[0], env) + evalExpr(a[1], env)) & m) >>> 0;
    case 'sub': return ((evalExpr(a[0], env) - evalExpr(a[1], env)) & m) >>> 0;
    case 'and': return (evalExpr(a[0], env) & evalExpr(a[1], env)) >>> 0;
    case 'or': return (evalExpr(a[0], env) | evalExpr(a[1], env)) >>> 0;
    case 'xor': return (evalExpr(a[0], env) ^ evalExpr(a[1], env)) >>> 0;
    case 'not': return (~evalExpr(a[0], env) & m) >>> 0;
    case 'eq': return evalExpr(a[0], env) === evalExpr(a[1], env) ? 1 : 0;
    case 'ult': return evalExpr(a[0], env) < evalExpr(a[1], env) ? 1 : 0;
    case 'ite': return evalExpr(a[0], env) ? evalExpr(a[1], env) : evalExpr(a[2], env);
    case 'slice': return (evalExpr(a[0], env) >>> e.lo!) & m;
    case 'concat': return ((evalExpr(a[0], env) << a[1].w) | evalExpr(a[1], env)) >>> 0;
    case 'zext': return evalExpr(a[0], env);
    case 'sext': { const x = evalExpr(a[0], env), w = a[0].w; return ((x & (1 << (w - 1))) ? (x | (~mask(w) & m)) : x) >>> 0; }
  }
  throw new Error(`eval: ${e.op}`);
}

// Runs statements. `io` supplies the bus: read(addr, cycle, kind) -> byte and write(addr, value, cycle).
// `env.pc0` is the instruction's first address; ifetch(i) reads pc0 + i. Returns nothing; env.cyc advances.
function execStmts(stmts: readonly Stmt[], env: ExecEnv, io: Io): void {
  for (const s of stmts) {
    switch (s.s) {
      case 'let': env.tmp[s.t] = evalExpr(s.e, env); break;
      case 'set': env.st[s.name] = evalExpr(s.e, env); break;
      case 'ifetch': env.imm[s.i] = io.read((env.pc0 + s.i) & 0xffff, env.cyc++, 'fetch'); break;
      case 'load': env.tmp[s.t] = io.read(evalExpr(s.a, env), env.cyc++, 'load'); break;
      case 'store': io.write(evalExpr(s.a, env), evalExpr(s.v, env), env.cyc++); break;
      case 'tick': env.cyc += s.n; break;
      case 'if': execStmts(evalExpr(s.c, env) ? s.then : s.else, env, io); break;
      default: throw new Error(`exec: ${(s as Stmt).s}`);
    }
  }
}

// ------------------------------------------------------------------ compiling to JavaScript
// The same meaning, as a JavaScript function (st, io, pc0, imm) -> cycles. The evaluator above is the
// definition; this is its predecoded twin, and checks hold the two to the same results.
function compileStmts(stmts: readonly Stmt[]): { src: string; fn: CompiledStmts } {
  let src = '', n = 0;
  const ex = (e: Expr): string => {
    switch (e.k) {
      case 'const': return String(e.v);
      case 'loc': return `st.${e.name}`;
      case 'tmp': return `t_${e.name}`;
      case 'imm': return `imm[${e.i}]`;
    }
    const a = e.a, m = mask(e.w);
    switch (e.op) {
      case 'add': return `(((${ex(a[0])} + ${ex(a[1])}) & ${m}) >>> 0)`;
      case 'sub': return `(((${ex(a[0])} - ${ex(a[1])}) & ${m}) >>> 0)`;
      case 'and': return `((${ex(a[0])} & ${ex(a[1])}) >>> 0)`;
      case 'or': return `((${ex(a[0])} | ${ex(a[1])}) >>> 0)`;
      case 'xor': return `((${ex(a[0])} ^ ${ex(a[1])}) >>> 0)`;
      case 'not': return `((~${ex(a[0])} & ${m}) >>> 0)`;
      case 'eq': return `(${ex(a[0])} === ${ex(a[1])} ? 1 : 0)`;
      case 'ult': return `(${ex(a[0])} < ${ex(a[1])} ? 1 : 0)`;
      case 'ite': return `(${ex(a[0])} ? ${ex(a[1])} : ${ex(a[2])})`;
      case 'slice': return `((${ex(a[0])} >>> ${e.lo}) & ${m})`;
      case 'concat': return `(((${ex(a[0])} << ${a[1].w}) | ${ex(a[1])}) >>> 0)`;
      case 'zext': return ex(a[0]);
      case 'sext': { const w = a[0].w, v = `x${n++}`; return `((${v} = ${ex(a[0])}) & ${1 << (w - 1)} ? ((${v} | ${(~mask(w) & m) >>> 0}) >>> 0) : ${v})`; }
    }
    throw new Error(`compile: ${e.op}`);
  };
  const temps = new Set<string>();
  const walk = (ss: readonly Stmt[], ind: string) => {
    for (const s of ss) {
      switch (s.s) {
        case 'let': temps.add(s.t); src += `${ind}t_${s.t} = ${ex(s.e)};\n`; break;
        case 'set': src += `${ind}st.${s.name} = ${ex(s.e)};\n`; break;
        case 'ifetch': src += `${ind}imm[${s.i}] = io.read((pc0 + ${s.i}) & 65535, cyc++, 'fetch');\n`; break;
        case 'load': temps.add(s.t); src += `${ind}t_${s.t} = io.read(${ex(s.a)}, cyc++, 'load');\n`; break;
        case 'store': src += `${ind}io.write(${ex(s.a)}, ${ex(s.v)}, cyc++);\n`; break;
        case 'tick': src += `${ind}cyc += ${s.n};\n`; break;
        case 'if': src += `${ind}if (${ex(s.c)}) {\n`; walk(s.then, ind + '  '); src += `${ind}} else {\n`; walk(s.else, ind + '  '); src += `${ind}}\n`; break;
      }
    }
  };
  walk(stmts, '  ');
  const decl = [...temps].map((t) => `t_${t} = 0`).concat(Array.from({ length: n }, (_, i) => `x${i} = 0`));
  const body = `${decl.length ? `  let ${decl.join(', ')};\n` : ''}${src}  return cyc;\n`;
  return { src: body, fn: new Function('st', 'io', 'pc0', 'imm', 'cyc', body) as CompiledStmts };
}

// ------------------------------------------------------------------ analyses
// Every location read, every operand byte read, and the most loads on any path. A location counts as read
// if any expression on any path reads it (a read after a write on every path would also count: conservative).
function readSet(tpl: Template): { locs: string[]; imms: number[]; maxLoads: number } {
  const locs = new Set<string>(), imms = new Set<number>();
  const ex = (e: Expr) => { if (e.k === 'loc') locs.add(e.name); else if (e.k === 'imm') imms.add(e.i); else if (e.k === 'op') e.a.forEach(ex); };
  const loads = (ss: readonly Stmt[]) => {
    let n = 0;
    for (const s of ss) {
      // every expression a statement holds, whatever its kind (e, a, v, c)
      const x = s as { e?: Expr; a?: Expr; v?: Expr; c?: Expr };
      if (x.e) ex(x.e); if (x.a) ex(x.a); if (x.v) ex(x.v); if (x.c) ex(x.c);
      if (s.s === 'load') n++;
      if (s.s === 'if') n += Math.max(loads(s.then), loads(s.else));
    }
    return n;
  };
  const maxLoads = loads(tpl.body);
  return { locs: [...locs].sort(), imms: [...imms].sort(), maxLoads };
}

// Every location written on any path.
function writeSet(tpl: Template): string[] {
  const out = new Set<string>();
  const walk = (ss: readonly Stmt[]) => { for (const s of ss) { if (s.s === 'set') out.add(s.name); if (s.s === 'if') { walk(s.then); walk(s.else); } } };
  walk(tpl.body);
  return [...out].sort();
}

// The M-cycle at which each timed statement runs, on every path through the body: [{choice, events, cycles}].
// `choice` spells the branch taken at each if, in order (T or F); an event is {id, kind, cycle, n}.
function timing(tpl: Template): TimedPath[] {
  const join = (a: TimedPath, x: TimedPath, tag: string): TimedPath => ({ choice: a.choice + tag + x.choice, events: a.events.concat(x.events.map((ev) => ({ ...ev, cycle: ev.cycle + a.cycles }))), cycles: a.cycles + x.cycles });
  const seq = (ss: readonly Stmt[], prefix: string): TimedPath[] => {
    let alts: TimedPath[] = [{ choice: '', events: [], cycles: 0 }];
    ss.forEach((s, i) => {
      const id = `${prefix}/${i}`;
      if (s.s === 'if') {
        const t = seq(s.then, `${id}/then`), e = seq(s.else, `${id}/else`), next: TimedPath[] = [];
        for (const a of alts) { for (const x of t) next.push(join(a, x, 'T')); for (const x of e) next.push(join(a, x, 'F')); }
        alts = next;
        return;
      }
      const n = s.s === 'tick' ? s.n : s.s === 'ifetch' || s.s === 'load' || s.s === 'store' ? 1 : 0;
      if (n) alts = alts.map((a) => ({ choice: a.choice, events: a.events.concat([{ id, kind: s.s, cycle: a.cycles, n }]), cycles: a.cycles + n }));
    });
    return alts;
  };
  const head: TimedPath = { choice: '', events: tpl.fetch.map((s, i) => ({ id: `fetch/${i}`, kind: 'ifetch', cycle: i, n: 1 })), cycles: tpl.fetch.length };
  return seq(tpl.body, 'body').map((x) => join(head, x, ''));
}

// The effect class of each bus access whose address is a constant, given constant operand bytes.
function effectOf(machine: Machine, addr: number, dir: 'read' | 'write'): { region: string; cls: EffectClass } {
  const r = machine.regionAt(addr & 0xffff)!; // the bus map covers every 16-bit address (defineMachine checks)
  return { region: r.name, cls: dir === 'read' ? r.read : r.write };
}

// ------------------------------------------------------------------ printing
const INFIX: Partial<Record<OpKind, string>> = { add: '+', sub: '-', and: '&', or: '|', xor: '^', eq: '==', ult: '<u' };
function show(e: Expr): string {
  switch (e.k) {
    case 'const': return e.w === 1 ? String(e.v) : e.v > 9 ? `0x${e.v.toString(16).toUpperCase()}` : String(e.v);
    case 'loc': return e.name;
    case 'tmp': return e.name;
    case 'imm': return `imm${e.i}`;
  }
  if (INFIX[e.op]) return `(${show(e.a[0])} ${INFIX[e.op]} ${show(e.a[1])})`;
  switch (e.op) {
    case 'not': return `~${show(e.a[0])}`;
    case 'ite': return `(${show(e.a[0])} ? ${show(e.a[1])} : ${show(e.a[2])})`;
    case 'slice': return e.n === 1 ? `${show(e.a[0])}[${e.lo}]` : `${show(e.a[0])}[${e.lo! + e.n! - 1}:${e.lo}]`;
    case 'concat': return `{${show(e.a[0])}, ${show(e.a[1])}}`;
    case 'zext': return `zext${e.n}(${show(e.a[0])})`;
    case 'sext': return `sext${e.n}(${show(e.a[0])})`;
  }
  return e.op;
}
function showStmts(ss: readonly Stmt[], ind = '  '): string[] {
  const out: string[] = [];
  for (const s of ss) {
    switch (s.s) {
      case 'let': out.push(`${ind}let ${s.t} = ${show(s.e)}`); break;
      case 'set': out.push(`${ind}${s.name} := ${show(s.e)}`); break;
      case 'ifetch': out.push(`${ind}ifetch ${s.i}`); break;
      case 'load': out.push(`${ind}${s.t} = load ${show(s.a)}`); break;
      case 'store': out.push(`${ind}store ${show(s.a)}, ${show(s.v)}`); break;
      case 'tick': out.push(`${ind}tick${s.n > 1 ? ' ' + s.n : ''}`); break;
      case 'if':
        out.push(`${ind}if ${show(s.c)}`, ...showStmts(s.then, ind + '  '));
        if (s.else.length) out.push(`${ind}else`, ...showStmts(s.else, ind + '  '));
        break;
    }
  }
  return out;
}
function showTemplate(tpl: Template): string {
  // a machine-step template has no bytes and no decode
  if (!tpl.fetch.length) return [`${tpl.id}  ${tpl.mnemonic}`, ...showStmts(tpl.body)].join('\n');
  const lines = [`${tpl.id}  ${tpl.mnemonic}  (${tpl.length} byte${tpl.length > 1 ? 's' : ''})`];
  lines.push(`  decode: ${tpl.fetch.map((s) => `ifetch ${s.i}`).join(', ')}`);
  lines.push(...showStmts(tpl.body));
  return lines.join('\n');
}

export { MAXW, mask, OPS, CLASSES, defineMachine, builder, template, evalExpr, execStmts, compileStmts, readSet, writeSet, timing, effectOf, show, showStmts, showTemplate };
