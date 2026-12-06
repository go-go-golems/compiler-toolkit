// The specializer: an online partial evaluator for sem, Chapter 3's subject.
// From: the book's lib/sem/specialize.js; see NOTICE.
//
// `specializeBlock(machine, code, pc, opts)` follows the guest's instructions from `pc` while their bytes come from
// static memory. It runs every part of each template whose inputs it knows, and emits the rest as a residual
// program, a list of sem statements that does what the instructions do to the parts it did not know.
//   code.read(addr) -> byte, for the static regions only; code.bank is the ROM bank mapped at 0x4000-0x7FFF
//   opts.maxInstrs  stop after this many instructions (default 32)
//   opts.eager      write each location when the template writes it, instead of once at the exit
//   opts.known      { location: value } known at the start, besides PC
//   opts.codeAt(pc) code outside static memory to specialize anyway, its bytes from code.read (Chapter 13's code in
//                   RAM, which a guard checks before the block runs); data read there stays dynamic
// What is known (static): PC, the instruction bytes, every byte read from ROM at a constant address, and every value
// computed from those alone. Everything else is dynamic. A location's value lives in the specializer's environment
// until the block ends; the residual program writes each changed location once, at the exit.
//
// Each entry of the result's `instrs` keeps `frame`, the environment before the instruction (each location as a
// constant, its value at the block's start, or a temporary), and `cycles`, the M-cycles taken before it; `check` marks
// an instruction after which a class check may leave the block.
//
// The block ends after an instruction that leaves PC unknown, branches on something unknown, stores to an address
// not known to be private, or writes IME, EIP, MODE, IE or IF; or before an instruction whose bytes are not in
// static memory. A block that read any byte from 0x4000-0x7FFF depends on the bank mapped there: its `promise`.

import * as SM83 from '../sm83/spec.ts';
import * as S from './core.ts';

/** an expression of the residual program; a class check's condition carries a label (`sync(…)`) for printing */
export type RExpr = S.Expr & { readonly label?: string };
/** a statement of the residual program: a sem statement, with the guest statement it comes from (`2:4005:body/3`);
 *  an `if` that is a class check has `check` */
export type Residual = (Exclude<S.Stmt, S.IfStmt> | ResidualIf) & { readonly origin?: string };
export interface ResidualIf {
  readonly s: 'if';
  readonly c: RExpr;
  readonly then: readonly Residual[];
  readonly else: readonly Residual[];
  readonly check?: boolean;
}
/** where the guest's code is: its bytes (static memory only) and the ROM bank mapped at 0x4000-0x7FFF */
export interface Code { read(addr: number): number; bank: number }
export interface SpecializeOptions {
  maxInstrs?: number;
  eager?: boolean;
  known?: Record<string, number>;
  codeAt?: (pc: number) => boolean;
  stopAt?: ReadonlySet<number>;
}
/** one guest instruction of a block: the environment before it (frame), the M-cycles taken before it */
export interface Instr {
  pc: number;
  tpl: S.Template;
  bytes: number[];
  frame: Readonly<Record<string, S.Expr>>;
  cycles: number;
  check?: boolean;
}
export interface Specialized {
  pc: number;
  /** the bank the block depends on, if it read 0x4000-0x7FFF */
  promise: { bank: number } | null;
  instrs: Instr[];
  /** why the block ends */
  end: string;
  tpl: S.Template;
  cycles: { min: number; max: number };
}
/** location -> its value (an expression) in the specializer's environment */
type Env = Map<string, S.Expr>;
/** temporaries -> their values; `#immN` -> operand byte N */
type Tmps = Map<string, S.Expr | number>;
/** how an instruction's statements end: normally, or after a branch on an unknown value (each arm again an outcome) */
type Outcome =
  | { body: Residual[]; env: Env; cond?: undefined }
  | { body: Residual[]; cond: S.Expr; then: Outcome; else: Outcome; origin: string; env?: undefined };
interface Flags { pc: number; end: string | null; checks: S.Expr[]; origin: string }

const CONTROL = new Set(['IME', 'EIP', 'MODE', 'HBUG', 'IE', 'IF']);
const leaf = (e: S.Expr) => e.k === 'const' || e.k === 'loc' || e.k === 'tmp';
const hex4 = (v: number) => v.toString(16).toUpperCase().padStart(4, '0');

function specializeBlock(machine: S.Machine, code: Code, pc0: number, opts: SpecializeOptions = {}): Specialized | null {
  const maxInstrs = opts.maxInstrs || 32;
  const names = Object.keys(machine.locations);
  const root: Residual[] = [];
  let out = root;          // residual statements, in order; after a class check, the check's else arm
  let nTmp = 0;
  const fresh = (w: number): S.TmpExpr => Object.freeze({ k: 'tmp', name: `r${nTmp++}`, w });
  const isStatic = (a: number) => S.effectOf(machine, a, 'read').cls === 'static';
  let promise: { bank: number } | null = null;
  const readStatic = (a: number) => { if (a >= 0x4000 && a < 0x8000) promise = { bank: code.bank }; return code.read(a); };
  // where a guest instruction is: its address, with the bank first if it is in the switchable bank (2:4005)
  const place = (pc: number) => (pc >= 0x4000 && pc < 0x8000 ? `${code.bank}:${hex4(pc)}` : hex4(pc));

  // partial evaluation of an expression: constants fold, through the evaluator itself
  // (every location is in env, every temporary a template reads it has set before)
  const pe = (e: S.Expr, env: Env, tmps: Tmps): S.Expr => {
    switch (e.k) {
      case 'const': return e;
      case 'loc': return env.get(e.name)!;
      case 'tmp': return tmps.get(e.name) as S.Expr;
      case 'imm': return Object.freeze({ k: 'const', w: 8, v: tmps.get(`#imm${e.i}`) as number });
    }
    if (e.op === 'ite') {
      const c = pe(e.a[0], env, tmps);
      if (c.k === 'const') return pe(c.v ? e.a[1] : e.a[2], env, tmps);
    }
    const a = e.a.map((x) => pe(x, env, tmps));
    if (e.op === 'slice' && a[0].k === 'op' && a[0].op === 'concat') {
      const [hi, lo] = a[0].a;
      if (e.lo === 0 && e.n === lo.w) return lo;
      if (e.lo === lo.w && e.n === hi.w) return hi;
    }
    const node = Object.freeze({ ...e, a: Object.freeze(a) });
    if (a.every((x) => x.k === 'const')) return Object.freeze({ k: 'const', w: e.w, v: S.evalExpr(node, { st: {}, tmp: {}, imm: [] }) });
    return node;
  };
  // a dynamic value that is not already a leaf is computed once, into a residual temporary
  const bind = (v: S.Expr, out: Residual[]) => { if (leaf(v)) return v; const t = fresh(v.w); out.push(Object.freeze({ s: 'let', t: t.name, e: v, origin: curOrigin() })); return t; };
  let curFlags: Flags | null = null;
  const curOrigin = () => (curFlags ? curFlags.origin : undefined);

  // Specialize statements `ss` in environment env, appending residual statements to `body`. Returns how the
  // instruction ends: { body, env } normally, or { body, cond, then, else } after a branch on an unknown value,
  // where each arm is again such a result, with its own copy of the environment.
  function stmts(ss: readonly S.Stmt[], env: Env, tmps: Tmps, body: Residual[], flags: Flags, path = 'body'): Outcome {
    for (let i = 0; i < ss.length; i++) {
      const s = ss[i];
      flags.origin = `${place(flags.pc)}:${path}/${i}`; // the guest statement every residual statement below comes from
      switch (s.s) {
        case 'let': tmps.set(s.t, bind(pe(s.e, env, tmps), body)); break;
        case 'set': {
          if (opts.eager && s.name !== 'PC') {
            // the eager variant: every location is written when the template writes it, as an interpreter does
            body.push(Object.freeze({ s: 'set', name: s.name, e: pe(s.e, env, tmps) }));
            if (CONTROL.has(s.name)) flags.end = flags.end || `writes ${s.name}`;
            break;
          }
          let v = pe(s.e, env, tmps);
          if (v.k === 'loc' && v.name !== s.name) { const t = fresh(v.w); body.push(Object.freeze({ s: 'let', t: t.name, e: v, origin: flags.origin })); v = t; }
          lastWrite.set(s.name, flags.origin);
          env.set(s.name, bind(v, body));
          if (CONTROL.has(s.name)) flags.end = flags.end || `writes ${s.name}`;
          break;
        }
        case 'ifetch': {
          tmps.set(`#imm${s.i}`, readStatic((flags.pc + s.i) & 0xffff));
          body.push(Object.freeze({ s: 'tick', n: 1, origin: flags.origin })); // a read of static memory: only its cycle remains
          break;
        }
        case 'tick': body.push(Object.freeze({ ...s, origin: flags.origin })); break;
        case 'load': {
          const a = pe(s.a, env, tmps);
          if (a.k === 'const' && isStatic(a.v)) { tmps.set(s.t, Object.freeze({ k: 'const', w: 8, v: readStatic(a.v) })); body.push(Object.freeze({ s: 'tick', n: 1, origin: flags.origin })); break; }
          const t = fresh(8);
          body.push(Object.freeze({ s: 'load', t: t.name, a, origin: flags.origin }));
          tmps.set(s.t, t);
          break;
        }
        case 'store': {
          const a = pe(s.a, env, tmps), v = pe(s.v, env, tmps);
          body.push(Object.freeze({ s: 'store', a, v, origin: flags.origin }));
          const cls = a.k === 'const' ? S.effectOf(machine, a.v, 'write').cls : 'unknown';
          if (cls === 'unknown') flags.checks.push(a); // checked at the end of the instruction
          else if (cls !== 'private') flags.end = flags.end || `store to ${cls}`;
          break;
        }
        case 'if': {
          const c = pe(s.c, env, tmps), rest = ss.slice(i + 1);
          if (c.k === 'const') return stmts((c.v ? s.then : s.else).concat(rest), env, tmps, body, flags, `${path}/${i}/${c.v ? 'then' : 'else'}`);
          flags.end = flags.end || 'branch';
          const at = flags.origin;
          const arm = (list: readonly S.Stmt[], side: string) => stmts(list.concat(rest), new Map(env), new Map(tmps), [], flags, `${path}/${i}/${side}`);
          return { body, cond: c, then: arm(s.then, 'then'), else: arm(s.else, 'else'), origin: at };
        }
      }
    }
    return { body, env };
  }

  // the exit: write every location whose value changed (a location known at the start, and still holding the
  // value it was known to hold, has not changed)
  const known = opts.known || {};
  const unchanged = (n: string, v: S.Expr) => (v.k === 'loc' && v.name === n) || (v.k === 'const' && n in known && known[n] === v.v);
  const lastWrite = new Map<string, string>();
  const exitStmts = (env: Env): Residual[] =>
    names.filter((n) => !unchanged(n, env.get(n)!)).map((n) => Object.freeze({ s: 'set', name: n, e: env.get(n)!, origin: lastWrite.get(n) }));
  const close = (r: Outcome): Residual[] =>
    r.body.concat(r.cond ? [Object.freeze({ s: 'if', c: r.cond, then: Object.freeze(close(r.then)), else: Object.freeze(close(r.else)), origin: r.origin })] : exitStmts(r.env));

  // the address classes a store can have that make it a sync point, as one 1-bit expression over the address
  const syncRanges: [number, number][] = [];
  for (const r of machine.bus) {
    const sync = r.write === 'shared' || r.write === 'device' || r.write === 'remap';
    const last = syncRanges[syncRanges.length - 1];
    if (sync && last && last[1] + 1 === r.lo) last[1] = r.hi; else if (sync) syncRanges.push([r.lo, r.hi]);
  }
  const c16 = (v: number): S.ConstExpr => Object.freeze({ k: 'const', w: 16, v });
  const op = (o: S.OpKind, a: S.Expr[], w: number): S.OpExpr => Object.freeze({ k: 'op', op: o, a: Object.freeze(a), w });
  const inRange = (a: S.Expr, [lo, hi]: [number, number]) => {
    const ge = lo === 0 ? null : op('not', [op('ult', [a, c16(lo)], 1)], 1);
    const le = hi === 0xffff ? null : op('ult', [a, c16(hi + 1)], 1);
    return ge && le ? op('and', [ge, le], 1) : ge || le;
  };
  const syncCheck = (addrs: S.Expr[]): RExpr => {
    // (a sync range is never the whole address space, so each term is an expression)
    const terms = addrs.flatMap((a) => syncRanges.map((r) => inRange(a, r)!));
    const e = terms.reduce((x, y) => op('or', [x, y], 1));
    return Object.freeze({ ...e, label: `sync(${addrs.map((a) => S.show(a)).join(', ')})` });
  };

  const env: Env = new Map(names.map((n) => [n, Object.freeze({ k: 'loc', name: n, w: machine.locations[n] })]));
  env.set('PC', Object.freeze({ k: 'const', w: 16, v: pc0 }));
  for (const [n, v] of Object.entries(opts.known || {})) env.set(n, Object.freeze({ k: 'const', w: machine.locations[n], v }));
  const instrs: Instr[] = [];
  let end: string | null = null, last: Outcome | null = null;
  while (instrs.length < maxInstrs) {
    const pc = env.get('PC')!;
    if (pc.k !== 'const') { end = 'PC unknown'; break; }
    if (!isStatic(pc.v) && !(opts.codeAt && opts.codeAt(pc.v))) { end = 'code not in static memory'; break; }
    // opts.stopAt: addresses where a block must end, so that each block is a basic block (Chapter 8)
    if (instrs.length && opts.stopAt && opts.stopAt.has(pc.v)) { end = 'leader'; break; }
    // the guest state before this instruction, as the residual program holds it, and the M-cycles the block has
    // taken so far: Chapter 6's frame state
    const frame = Object.freeze(Object.fromEntries(env));
    let cycles = 0;
    for (let ss: readonly Residual[] = root; ;) {
      for (const x of ss) cycles += x.s === 'tick' ? x.n : x.s === 'load' || x.s === 'store' ? 1 : 0;
      const last = ss[ss.length - 1];
      if (last && last.s === 'if' && last.check) ss = last.else; else break;
    }
    const b0 = readStatic(pc.v), b1 = b0 === 0xcb ? readStatic((pc.v + 1) & 0xffff) : undefined;
    const tpl = P().decode(b0, b1)!; // every opcode has a template
    const tmps: Tmps = new Map([['#imm0', b0]]); if (b1 !== undefined) tmps.set('#imm1', b1);
    const flags: Flags = { pc: pc.v, end: null, checks: [], origin: `${place(pc.v)}:fetch/0` };
    curFlags = flags;
    for (let i = 0; i < tpl.fetch.length; i++) out.push(Object.freeze({ s: 'tick', n: 1, origin: `${place(pc.v)}:fetch/${i}` }));
    env.set('PC', Object.freeze({ k: 'const', w: 16, v: (pc.v + tpl.length) & 0xffff }));
    last = stmts(tpl.body, env, tmps, out, flags);
    instrs.push({ pc: pc.v, tpl, bytes: Array.from({ length: tpl.length }, (_, i) => tmps.get(`#imm${i}`) as number), frame, cycles });
    if (last.cond) { end = flags.end; break; }
    if (flags.end) { end = flags.end; break; }
    if (flags.checks.length && instrs.length < maxInstrs) {
      // A store whose address was unknown may have been a sync point: if it was, the block stops here, with the
      // state as this instruction left it; otherwise it goes on, in the else arm.
      const cont: Residual[] = [];
      out.push(Object.freeze({ s: 'if', c: syncCheck(flags.checks), then: Object.freeze(exitStmts(env)), else: cont, check: true, origin: `${place(pc.v)}:check` }));
      instrs[instrs.length - 1].check = true;
      out = cont;
    }
  }
  if (!end) end = 'length';
  if (!instrs.length) return null;
  // (an instruction ran: last is set)
  if (last!.cond) out.push(...close(last!).slice(last!.body.length)); else out.push(...exitStmts(env));
  const body = freezeAll(root);
  const tpl = S.template({ id: `block:${(promise ? promise.bank : 0).toString(16)}:${pc0.toString(16).toUpperCase().padStart(4, '0')}`, mnemonic: `block of ${instrs.length}`, length: 0, fetch: [], body });
  const paths = S.timing(tpl);
  return { pc: pc0, promise, instrs, end, tpl, cycles: { min: Math.min(...paths.map((p) => p.cycles)), max: Math.max(...paths.map((p) => p.cycles)) } };
}

// freeze the nested lists, merging adjacent ticks into one (time is the count, not the statements)
const freezeAll = (ss: readonly Residual[]): readonly Residual[] => {
  const out: Residual[] = [];
  for (const s of ss) {
    if (s.s === 'tick' && out.length && out[out.length - 1].s === 'tick') out[out.length - 1] = Object.freeze({ ...out[out.length - 1], n: (out[out.length - 1] as S.TickStmt).n + s.n }) as Residual;
    else out.push(s.s === 'if' ? Object.freeze({ ...s, then: freezeAll(s.then), else: freezeAll(s.else) }) : s);
  }
  return Object.freeze(out);
};

// the residual program as text; a class check prints as sync(addresses)
function showResidual(ss: readonly Residual[], ind = '  '): string[] {
  const out: string[] = [];
  for (const s of ss) {
    if (s.s === 'if') {
      out.push(`${ind}if ${s.c.label || S.show(s.c)}`, ...showResidual(s.then, ind + '  '));
      if (s.else.length) out.push(`${ind}else`, ...showResidual(s.else, ind + '  '));
    } else out.push(...S.showStmts([s], ind));
  }
  return out;
}

// remove residual temporaries nothing reads (after the exit writes, a flag computed and overwritten in the block)
function deadCode(stmts: readonly Residual[]): readonly Residual[] {
  const used = new Set<string>();
  const uses = (e: S.Expr): void => { if (e.k === 'tmp') used.add(e.name); else if (e.k === 'op') e.a.forEach(uses); };
  // (x: the statement's expressions, whichever of e, a, v, c its kind has)
  const scan = (ss: readonly Residual[]) => { for (const s of ss) { const x = s as { e?: S.Expr; a?: S.Expr; v?: S.Expr; c?: S.Expr }; if (x.e) uses(x.e); if (x.a) uses(x.a); if (x.v) uses(x.v); if (x.c) uses(x.c); if (s.s === 'if') { scan(s.then); scan(s.else); } } };
  let ss = stmts, changed = true;
  while (changed) {
    used.clear(); scan(ss);
    const keep = (list: readonly Residual[]): readonly Residual[] => freezeAll(list.filter((s) => !(s.s === 'let' && !used.has(s.t))).map((s) => (s.s === 'if' ? Object.freeze({ ...s, then: keep(s.then), else: keep(s.else) }) : s)));
    const next = keep(ss);
    changed = JSON.stringify(next) !== JSON.stringify(ss);
    ss = next;
  }
  return ss;
}

const P = () => SM83;

export { specializeBlock, deadCode, showResidual };
