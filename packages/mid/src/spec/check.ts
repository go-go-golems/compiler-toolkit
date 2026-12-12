// spec/check.ts — the check of each specialized copy against the interpreter it came from (CTK-045 design §6), and
// the validation of the facts the specializer derived from branches (§6.3).
//
// A copy is a marker node of a specialization (the interpreter's dispatch at one key value) with the nodes and edge
// blocks it reaches before the next marker node or the return. For generated states — the node's entry state made
// concrete: its constants, its regions at scratch addresses, a generated value for each dynamic slot — the
// interpreter's mid runs one turn from the marker block, and the copy runs from its block on the same values. Both
// must leave the same way (the marker at the same key value, or a return), with every slot of the state the copy's
// exit enters equal to what the interpreter holds there, the same calls with the same arguments, and the same globals.
//
// The states are the product of a boundary set per dynamic slot while it has at most `maxProduct` members, then
// `random` random ones. This tests; it does not prove (no SMT solver: the toolkit has no dependencies).

import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import type { MidRuntime } from '../runtime.ts';
import type { WasmModule } from '../module.ts';
import { VALUE_FACTS } from '../values.ts';
import { POISON } from '../facts.ts';
import type { Abs, SpecNode, Specialization } from './specialize.ts';

type V = AnyValue;
type B = Block<any>;

export interface CopyCheckOptions {
  /** the most states of a boundary product per copy (default 4096) */
  maxProduct?: number;
  /** random states per copy, after the product (default 256) */
  random?: number;
  /** the random generator's seed */
  seed?: number;
}

export interface CopyCheckResult {
  /** copies checked (marker nodes) */
  copies: number;
  /** states run, over all copies */
  states: number;
  /** what differed: key, node, slot, the two values */
  failures: string[];
}

const I32_EDGES = [0, 1, -1, 2, -0x80000000, -0x7fffffff, 0x7fffffff, 0x7ffffffe];
const I64_EDGES = [0n, 1n, -1n, 2n, -(1n << 63n), (1n << 63n) - 1n, 0x7fffffffn, -0x80000000n];

/** a small deterministic generator (xorshift32) */
function rng(seed: number): () => number {
  let x = seed | 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return x | 0;
  };
}
const edgesOf = (t: string): unknown[] => (t === 'i64' || t === 'f64' ? I64_EDGES.map(x => (t === 'f64' ? BigInt.asUintN(64, x) : x)) : t === 'f32' ? I32_EDGES.map(x => x >>> 0) : I32_EDGES);
function randomOf(t: string, r: () => number): unknown {
  if (t === 'i64') return (BigInt(r()) << 32n) | BigInt(r() >>> 0);
  if (t === 'f64') return BigInt.asUintN(64, (BigInt(r()) << 32n) | BigInt(r() >>> 0));
  if (t === 'f32') return r() >>> 0;
  // small values hit more of a handler's paths than uniform ones
  return r() & 1 ? r() % 64 : r();
}

/** a concrete memory and runtime for one run: the module's data and globals, calls through the module */
/** a call a run made: the function, its arguments, and the 512 bytes around each argument that may be an address */
interface Call {
  f: number;
  args: unknown[];
  around: (Uint8Array | null)[];
}
const AROUND = 256;

/** the program's memory size, in pages; the regions of the check live in the page after it */
const memPages = (wasm: WasmModule): number => Math.max(2, Number(wasm.mems[0]?.limits?.min ?? 2));

function runtime(mod: { run(n: string, a: unknown[], c: unknown): unknown; meta: any }, wasm: WasmModule, log: Call[]): MidRuntime & { buf: Uint8Array } {
  const pages = memPages(wasm) + 1;
  const u8 = new Uint8Array(pages * 65536);
  for (const d of wasm.datas) if (d.mode === 'active' && d.offset?.[0]?.op === 'i32.const') u8.set(d.bytes, (d.offset[0].value as number) >>> 0);
  const dv = new DataView(u8.buffer);
  const globals = wasm.globals.map(g => ({ value: g.init[0]?.value ?? 0 }));
  const fail = (): never => {
    throw new Error('not in a copy check');
  };
  const ctx: any = {
    buf: u8,
    mem0: () => ({
      u8,
      dv,
      size: u8.length,
      pages,
      grow: () => -1,
      fill: (d: number, x: number, n: number) => void u8.fill(x, d, d + n),
      copyWithin: (d: number, s: number, n: number) => void u8.copyWithin(d, s, s + n),
    }),
    strictBounds: false,
    globals,
    stackPointer: mod.meta.stackPointer !== undefined ? globals[mod.meta.stackPointer] : null,
    tables: [],
    funcs: [],
    call: (f: number, args: unknown[]) => {
      log.push({ f, args: [...args], around: args.map(a => (typeof a === 'number' && a >>> 0 >= AROUND && (a >>> 0) + AROUND <= u8.length ? u8.slice((a >>> 0) - AROUND, (a >>> 0) + AROUND) : null)) });
      const name = mod.meta.fnNames[f];
      if (f < (mod.meta.imports ?? 0) || !name) throw new Error(`a call of import ${f} in a copy check`);
      return mod.run(name, args, ctx) as unknown[];
    },
    callIndirect: fail,
    memoryInit: fail,
    dataDrop: fail,
    tableInit: fail,
    elemDrop: fail,
    tableCopy: fail,
  };
  return ctx;
}

type Stop = { block: B; args: unknown[]; env: Map<V, unknown> } | { ret: unknown[] } | { trap: string };

/** run blocks from `start` (its parameters `params`, values `env` known) until `stop(block)` is true for a block entered */
function step(start: B, params: unknown[], env0: Map<V, unknown>, stop: (b: B) => boolean, ctx: any, fuel = 1_000_000): Stop {
  const env = new Map(env0);
  let blk = start,
    passed = params;
  try {
    for (;;) {
      (blk.params as V[]).forEach((p, i) => env.set(p, passed[i]));
      let next: B | null = null;
      for (const v of blk.values() as V[]) {
        if (v.kind === 'arg') continue;
        if (--fuel < 0) throw new Error('out of fuel');
        const a = (v.args as V[]).map(x => {
          if (!env.has(x)) throw new Error(`${x.ref} read before it is known`);
          return env.get(x);
        });
        if (v.op.terminator) {
          const argc: number[] = v.edgeArgc ?? [];
          const nEdge = argc.reduce((x, y) => x + y, 0);
          const c = (v.op.spec.control as any)(a.slice(0, a.length - nEdge), v.targets ?? [], ctx, v);
          if (c && typeof c === 'object' && 'ret' in c) return { ret: c.ret };
          let at = a.length - nEdge;
          for (let k = 0; k < c; k++) at += argc[k]!;
          passed = a.slice(at, at + argc[c]!);
          next = v.targets![c] as B;
          break;
        }
        env.set(v, (v.op.spec.eval as any)(a, v.attrs, ctx));
      }
      if (!next) throw new Error(`block ${blk.name} has no terminator`);
      blk = next;
      if (stop(blk)) {
        (blk.params as V[]).forEach((p, i) => env.set(p, passed[i]));
        return { block: blk, args: passed, env };
      }
    }
  } catch (e) {
    return { trap: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
}

/** the copy's value refines the interpreter's: equal, or the interpreter's is POISON (anything refines it) */
const same = (a: unknown, b: unknown): boolean => a === b || a === POISON;
const show = (x: unknown) => (typeof x === 'bigint' ? `${x}n` : String(x));

/** write a value of type t, w bytes wide, at a */
function poke(u8: Uint8Array, a: number, t: string, w: number, x: unknown): void {
  const dv = new DataView(u8.buffer);
  if (t === 'i64' || t === 'f64') {
    const b = BigInt.asUintN(64, x as bigint);
    for (let i = 0; i < w; i++) u8[a + i] = Number((b >> BigInt(8 * i)) & 0xffn);
  } else {
    const n = (x as number) >>> 0;
    for (let i = 0; i < w; i++) u8[a + i] = (n >>> (8 * i)) & 0xff;
  }
  void dv;
}
/** read a value of type t, w bytes wide, at a (an integer narrower than its type: zero-extended, as stored) */
function peek(u8: Uint8Array, a: number, t: string, w: number): unknown {
  let b = 0n;
  for (let i = w - 1; i >= 0; i--) b = (b << 8n) | BigInt(u8[a + i]!);
  if (t === 'i64') return BigInt.asIntN(64, b);
  if (t === 'f64') return b;
  if (t === 'f32') return Number(b);
  return w === 4 ? Number(BigInt.asIntN(32, b)) : Number(b);
}

/**
 * Check every copy of a specialization (made by `specializeMid`, before the optimizer ran on the caller) against the
 * interpreter. `mod` is the module (whose `run` makes the calls), `wasm` its description (memory, data, globals).
 */
export function checkCopies(mod: { run(n: string, a: unknown[], c: unknown): unknown; meta: any }, sp: Specialization, wasm: WasmModule, opts: CopyCheckOptions = {}): CopyCheckResult {
  const res: CopyCheckResult = { copies: 0, states: 0, failures: [] };
  const maxProduct = opts.maxProduct ?? 4096;
  const r = rng(opts.seed ?? 0x45);
  // region r lives at REGION + r * 4096 in the scratch memory, above the program's data
  const base = (rg: number) => memPages(wasm) * 65536 + rg * 4096;
  const markerBlocks = new Set(sp.nodes.filter(n => n.ctx === n).map(n => n.block));
  for (const n of sp.nodes) {
    if (n.ctx !== n) continue;
    res.copies++;
    const types = dynValues(n, sp).map(v => v.type as string);
    const states: unknown[][] = [];
    const product = types.reduce((p, t) => p * edgesOf(t).length, 1);
    if (product <= maxProduct) {
      const rec = (i: number, acc: unknown[]) => {
        if (i === types.length) return void states.push(acc);
        for (const x of edgesOf(types[i]!)) rec(i + 1, [...acc, x]);
      };
      rec(0, []);
    }
    for (let i = 0; i < (opts.random ?? 256); i++) states.push(types.map(t => randomOf(t, r)));
    // a value the copy knows not to be zero (it was tested) is not zero in the states either
    const nz = nonZero(n, sp);
    for (const input0 of states) {
      const input = input0.map((x, i) => (nz[i] && (x === 0 || x === 0n) ? (typeof x === 'bigint' ? 1n : 1) : x));
      res.states++;
      const f = checkOne(mod, sp, n, input, wasm, base, markerBlocks);
      if (f) {
        res.failures.push(`key ${String(n.key)} (node ${n.id}): ${f} [inputs ${input.map(show).join(', ')}]`);
        break; // one failure per copy is enough to name it
      }
    }
  }
  return res;
}

/** the dynamic values of a node's entry state (its parameters, or values of the code before it), in slot order */
function dynValues(n: SpecNode, sp: Specialization): V[] {
  const out = new Set<V>();
  const s = n.entry!;
  for (const v of sp.order(n.block)) {
    const a = s.env.get(v);
    if (a?.k === 'dyn') out.add(a.x as V);
  }
  for (const r of [...s.mem.keys()].sort((a, b) => a - b)) for (const e of s.mem.get(r)!) if (e.val?.k === 'dyn') out.add(e.val.x as V);
  return [...out];
}

/** for each of dynValues: whether the state says it is not zero */
function nonZero(n: SpecNode, sp: Specialization): boolean[] {
  const s = n.entry!;
  const nz = new Map<V, boolean>();
  for (const v of sp.order(n.block)) {
    const a = s.env.get(v);
    if (a?.k === 'dyn') nz.set(a.x as V, !!a.nz);
  }
  for (const es of s.mem.values()) for (const e of es) if (e.val?.k === 'dyn') nz.set(e.val.x as V, !!e.val.nz);
  return dynValues(n, sp).map(v => !!nz.get(v));
}

function checkOne(mod: any, sp: Specialization, n: SpecNode, input: unknown[], wasm: WasmModule, base: (r: number) => number, markers: Set<B>): string | null {
  const logI: Call[] = [],
    logS: Call[] = [];
  const ci = runtime(mod, wasm, logI),
    cs = runtime(mod, wasm, logS);
  // the concrete entry state
  const vals = new Map<V, unknown>(dynValues(n, sp).map((x, i) => [x, input[i]]));
  // the slots that stay memory: at the same scratch addresses in both runs, below the frames the runs make
  const slotAt = new Map<V, number>([...sp.slots.keys()].map((v, i) => [v, 0x8000 + i * 256]));
  for (const [v, x] of sp.slots) vals.set(x, slotAt.get(v)!);
  const st = n.entry!;
  const concrete = (a: Abs): unknown => {
    switch (a.k) {
      case 'const':
        return a.c;
      case 'ptr':
        return base(a.r) + a.off;
      case 'slot':
        return slotAt.get(a.v);
      case 'frame':
        return 0xf000;
      case 'dyn':
        return vals.get(a.x as V);
    }
  };
  const env = new Map<V, unknown>();
  for (const v of sp.order(n.block)) {
    const a = st.env.get(v);
    if (a) env.set(v, concrete(a));
  }
  for (const [rg, es] of st.mem)
    for (const e of es) {
      const at = base(rg) + e.off;
      if (e.bytes) {
        ci.buf.set(e.bytes, at);
        continue;
      }
      const x = concrete(e.val!);
      poke(ci.buf, at, e.t!, e.w, x);
    }
  const params = (n.block.params as V[]).map(p => env.get(p));
  // the interpreter: one turn from the marker block
  const callee = sp.callee as Fn<any>;
  void callee;
  const oi = step(n.block, params, env, b => markers.has(b) || isMarker(b), ci);
  // the copy: from its block until it leaves its context
  const mine = (b: B) => {
    const o = sp.owner.get(b);
    return !!o && o.ctx === n && !(o.ctx === o && b === o.emitted && o !== n);
  };
  const os = step(n.emitted!, n.params!.map(p => vals.get(p)), vals, b => b === sp.after || !mine(b) || b === n.emitted, cs);
  // compare; where the interpreter's run is undefined (a UBError: C's signed overflow, say), any copy is right
  if ('trap' in oi && oi.trap.startsWith('UBError')) return null;
  if ('trap' in oi || 'trap' in os) return 'trap' in oi && 'trap' in os && oi.trap === os.trap ? null : `traps differ: interpreter ${'trap' in oi ? oi.trap : 'none'}, copy ${'trap' in os ? os.trap : 'none'}`;
  const calls = sameCalls(logI, logS, sp, base);
  if (calls) return calls;
  for (let g = 0; g < ci.globals.length; g++) if (!same(ci.globals[g]!.value, cs.globals[g]!.value) && g !== mod.meta.stackPointer) return `global ${g} differs: ${show(ci.globals[g]!.value)} vs ${show(cs.globals[g]!.value)}`;
  if ('ret' in oi) {
    if (!('block' in os) || os.block !== sp.after) return 'the interpreter returns, the copy does not';
    for (let i = 0; i < oi.ret.length; i++) if (!same(oi.ret[i], os.args[i])) return `return value ${i}: ${show(oi.ret[i])} vs ${show(os.args[i])}`;
    return null;
  }
  if ('ret' in os || !('block' in os)) return 'the copy returns, the interpreter does not';
  if (os.block === sp.after) return 'the copy returns, the interpreter goes on';
  const t = sp.owner.get(os.block);
  if (!t || t.emitted !== os.block) return `the copy leaves to ${os.block.name}, which is no node's block`;
  if (t.block !== oi.block) return `the copy goes to ${t.block.name}, the interpreter to ${oi.block.name}`;
  const key = (t.block.values() as V[]).find(v => v.kind === 'spec.key');
  void key;
  // every slot of the target's state
  const order = sp.order(t.block);
  const ts = t.entry!;
  const value = (a: Abs, want: unknown): unknown => (a.k === 'dyn' ? os.env.get(a.x as V) : a.k === 'const' ? a.c : a.k === 'ptr' ? base(a.r) + a.off : want);
  for (const v of order) {
    const a = ts.env.get(v);
    if (!a) continue;
    const want = oi.env.get(v);
    const got = value(a, want);
    if (!same(want, got)) return `at ${t.block.name} (key ${String(t.key)}), ${v.ref}: interpreter ${show(want)}, copy ${show(got)}`;
  }
  for (const [rg, es] of ts.mem)
    for (const e of es) {
      const at = base(rg) + e.off;
      const want = peek(ci.buf, at, e.t ?? (e.w === 8 ? 'i64' : 'i32'), e.w);
      let got: unknown;
      if (e.bytes) got = peek(e.bytes, 0, e.t ?? (e.w === 8 ? 'i64' : 'i32'), e.w);
      else {
        got = value(e.val!, want);
        // a narrow entry holds the whole value that was stored: compare its stored bytes
        if (e.w < 4 && typeof got === 'number') got = got & ((1 << (8 * e.w)) - 1);
      }
      if (!same(want, got)) return `at ${t.block.name} (key ${String(t.key)}), region ${rg} offset ${e.off}: interpreter ${show(want)}, copy ${show(got)}`;
    }
  return null;
}

/**
 * whether two runs made the same calls: the same functions, arguments equal, except that an address into one of the
 * interpreter's regions matches any address in the copy (where the region was written to a frame slot for the call)
 * whose bytes around it, over the region, are the same. A message if not.
 */
function sameCalls(a: Call[], b: Call[], sp: Specialization, base: (r: number) => number): string | null {
  const show = (c: Call[]) => c.map(x => `${x.f}(${x.args.map(String).join(', ')})`).join('; ');
  if (a.length !== b.length || a.some((c, i) => c.f !== b[i]!.f || c.args.length !== b[i]!.args.length)) return `calls differ: ${show(a)} vs ${show(b)}`;
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < a[i]!.args.length; j++) {
      const x = a[i]!.args[j],
        y = b[i]!.args[j];
      if (x === y) continue;
      const r = typeof x === 'number' ? sp.regions.findIndex((g, k) => x >>> 0 >= base(k) && x >>> 0 < base(k) + g.size) : -1;
      const ax = a[i]!.around[j],
        ay = b[i]!.around[j];
      if (r >= 0 && ax && ay) {
        const off = (x as number) - base(r);
        const lo = Math.max(0, AROUND - off),
          hi = Math.min(2 * AROUND, AROUND - off + sp.regions[r]!.size);
        let ok = true;
        for (let k = lo; k < hi && ok; k++) ok = ax[k] === ay[k];
        if (ok) continue;
        return `call ${i} (${a[i]!.f}): region ${r}'s bytes differ at the call`;
      }
      return `calls differ: ${show(a)} vs ${show(b)}`;
    }
  return null;
}

const isMarker = (b: B): boolean => (b.values() as V[]).find(x => x.kind !== 'arg')?.kind === 'spec.key';

// ------------------------------------------------------------------ the facts

export interface FactCheckResult {
  /** facts checked */
  facts: number;
  /** samples that took the fact's edge, over all facts */
  samples: number;
  failures: string[];
}

/**
 * Validate range facts that came from branches (VALUE_FACTS' `from`): sample the operands of the condition's
 * comparison (boundary values and random ones), keep the samples for which the condition, evaluated with mid's own
 * evals, takes the fact's edge, and check the fact's range holds for the refined operand. Shares no code with the
 * derivation (Spec.refineOrder).
 */
export function checkFacts(refines: readonly V[], opts: { random?: number; seed?: number } = {}): FactCheckResult {
  const res: FactCheckResult = { facts: 0, samples: 0, failures: [] };
  const r = rng(opts.seed ?? 0x46);
  for (const x2 of refines) {
    const f = VALUE_FACTS.get(x2);
    if (!f?.range || !f.from) continue;
    res.facts++;
    const x = x2.args[0] as V;
    const cond = f.from.cond;
    // the comparison under the condition, and its operands (constants stay constants)
    const leaves = new Set<V>();
    const collect = (v: V, d: number) => {
      if (v.kind === 'i32.const' || v.kind === 'i64.const') return;
      if (v === x || d === 0 || !(v.pure && v.args.length)) return void leaves.add(v);
      for (const a of v.args as V[]) collect(a, d - 1);
    };
    collect(cond, 2);
    if (!leaves.has(x)) {
      res.failures.push(`${x2.ref}: its value ${x.ref} is not an operand of ${cond.ref}`);
      continue;
    }
    const ls = [...leaves];
    const evalAt = (v: V, at: Map<V, unknown>): unknown => {
      if (at.has(v)) return at.get(v);
      if (v.kind === 'i32.const' || v.kind === 'i64.const') return v.attrs.value;
      return (v.op.spec.eval as any)((v.args as V[]).map(a => evalAt(a, at)), v.attrs, null);
    };
    const samples: unknown[][] = [];
    const product = ls.reduce((p, l) => p * edgesOf(l.type as string).length, 1);
    if (product <= 4096) {
      const rec = (i: number, acc: unknown[]) => (i === ls.length ? void samples.push(acc) : edgesOf(ls[i]!.type as string).forEach(v => rec(i + 1, [...acc, v])));
      rec(0, []);
    }
    for (let i = 0; i < (opts.random ?? 4096); i++) samples.push(ls.map(l => randomOf(l.type as string, r)));
    for (const s of samples) {
      const at = new Map<V, unknown>(ls.map((l, i) => [l, s[i]]));
      const c = evalAt(cond, at) as number;
      if ((c !== 0 ? 0 : 1) !== f.from.edge) continue;
      res.samples++;
      const xv = BigInt(at.get(x) as number | bigint);
      if (xv < f.range.lo || xv > f.range.hi) {
        res.failures.push(`${x2.ref}: ${x.ref} = ${xv} takes edge ${f.from.edge} of ${cond.ref}, outside [${f.range.lo}, ${f.range.hi}]`);
        break;
      }
    }
  }
  return res;
}
