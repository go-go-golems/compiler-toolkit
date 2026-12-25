// frag.ts — the built-in fragments: control flow (blocks and terminators), SSA (phis), block parameters (edges), and
// machine IRs (registers and assembly templates). Each is an ordinary tk.fragment: an IR takes what it needs with
// .use(...). Each one's type says the ops it defines and the members it adds, so an IR that uses it gets them typed.

import { Fragment } from './ir.ts';
import { addUse, addUsesFrom, countEdge, removeUsesFrom } from './value.ts';
import type { Block } from './function.ts';
import type { Builder } from './builder.ts';
import type { Value } from './value.ts';
import { TkError } from './diag.ts';
import { currentBy } from './context.ts';
import type { AnyValue, Edge, Val } from './types.ts';

/** physical registers chosen by a register allocator; a value without one prints as its virtual name */
export const REGS: WeakMap<object, string> = new WeakMap();

function target(b: { fn: any }, t: Block<any> | undefined): Block<any> {
  if (!t || t.fn !== b.fn) throw new TkError(`branch target ${t && t.name ? t.name : String(t)} is not a block of ${b.fn.name}`);
  return t;
}

/**
 * A value of the IR a builder T builds: what a fragment's builder member returns, typed for the IR that uses it.
 * twice<T>(this: T, x: Value): ValueOfBuilder<T> { return (this as AnyBuilder).add(x, x); }
 */
export type ValueOfBuilder<T> = T extends Builder<infer S> ? Val<S> : AnyValue;

// ------------------------------------------------------------------ cfg
/** cfg's builder members: each terminator returns the builder, so b.br(head).at(head) chains */
export interface CfgBuilder {
  br<T>(this: T, to: Block<any>): T;
  cbr<T>(this: T, cond: Value<any>, then: Block<any>, otherwise: Block<any>): T;
  ret<T>(this: T, v: Value<any>): T;
}
export interface CfgShape {
  ops: { br: { args: 0; attrs: {} }; cbr: { args: 1; attrs: {} }; ret: { args: 1; attrs: {} } };
  value: {};
  builder: CfgBuilder;
}

/** blocks, and the terminators br, cbr and ret; their control lambdas drive the interpreter */
export const cfg: Fragment<CfgShape> = new Fragment('cfg')
  .define(ir => {
    ir.hasBlocks = true;
    ir.op('br', { terminator: true, control: (_, [t]) => t });
    ir.op('cbr', { args: 1, terminator: true, control: ([c], [t, e]) => (c ? t : e) });
    ir.op('ret', { args: 1, terminator: true, control: ([v]) => ({ ret: v }) });
  })
  .builder({
    br(to: Block<any>) {
      this._make(this.ir.ops().get('br'), [], { targets: [target(this, to)] });
      return this.self;
    },
    cbr(cond: Value<any>, then: Block<any>, otherwise: Block<any>) {
      this._make(this.ir.ops().get('cbr'), [cond], { targets: [target(this, then), target(this, otherwise)] });
      return this.self;
    },
    ret(v: Value<any>) {
      this._make(this.ir.ops().get('ret'), [v]);
      return this.self;
    },
  }) as any;

// ------------------------------------------------------------------ ssa
/** ssa's value members */
export interface SsaValue {
  /** a phi's input along the edge from `block` */
  incoming<T>(this: T, block: Block<any>, v: Value<any>): T;
}
export interface SsaShape {
  ops: { phi: { args: '*'; attrs: {} } };
  value: SsaValue;
  builder: {};
}

/** phis: a phi gets its inputs one edge at a time with phi.incoming(block, value) */
export const ssa: Fragment<SsaShape> = new Fragment('ssa')
  .define(ir => ir.op('phi', { args: '*' }))
  .builder({
    phi() {
      return this._make(this.ir.ops().get('phi'), []);
    },
  })
  .op({
    incoming(block: Block<any>, v: Value<any>) {
      if (this.kind !== 'phi') throw new TypeError(`incoming(…) is for phis; ${this.ref} is a ${this.kind}`);
      if (v.fn !== this.fn) throw new TkError(`incoming: ${v.ref} belongs to another function`);
      this.args.push(v);
      this.incomingBlocks!.push(block);
      addUse(v, this, this.args.length - 1);
      this.fn._log(currentBy(), 'set-arg', this);
      return this;
    },
  }) as any;

// ------------------------------------------------------------------ regions
export interface RegionsShape {
  ops: { arg: { args: 0; attrs: {} }; yield: { args: '*'; attrs: {} } };
  value: {};
  builder: {};
}

/**
 * regions: an op may own bodies (OpSpec.regions), each one block with parameters that ends with `yield`. A body runs as
 * often as its owner's meaning says; there are no jumps in it. It may use every value that is visible at its owner.
 */
export const regions: Fragment<RegionsShape> = new Fragment('regions').define(ir => {
  if (!ir.ops().has('arg')) ir.op('arg');
  ir.op('yield', { args: '*', terminator: true });
}) as any;

// ------------------------------------------------------------------ edges
/** an edge given as block.to(...args); checked against the builder's function */
function edgeOf(b: { fn: any }, e: Edge | undefined, what: string): Edge {
  if (!e || !e.block || !Array.isArray(e.args))
    throw new TypeError(
      `${what} takes edges (block.to(...args)), got ${e && (e as unknown as Block).name ? `the block ${(e as unknown as Block).name}` : String(e)}`,
    );
  target(b, e.block);
  return e;
}

/** edges' builder members */
export interface EdgesBuilder {
  /** n new parameters of a block (opts.ids: their ids, for an importer) */
  params<T>(this: T, block: Block<any>, n: number, opts?: { ids?: number[] }): ValueOfBuilder<T>[];
  jump<T>(this: T, to: Edge): T;
  br<T>(this: T, cond: Value<any>, then: Edge, otherwise: Edge, hint?: unknown): T;
  switch<T>(this: T, x: Value<any>, cases: [unknown, Edge][], dflt: Edge): T;
  ret<T>(this: T, ...xs: Value<any>[]): T;
  trap<T>(this: T): T;
  /**
   * a terminator of the IR's own: any terminator op, its own operands, one edge per target, and its attributes; for
   * machine IRs whose branches compare (`blt a, b`), which br's one condition cannot say
   */
  branch<T>(this: T, kind: string, own: Value<any>[], edges: Edge[], attrs?: Record<string, unknown>): T;
}
/** edges' value members */
export interface EdgesValue {
  /** a terminator's operands before its edges' arguments */
  readonly own: Value<any>[];
  /** a terminator's edges: [{ block, args }] (for switch: the cases', then the default's) */
  readonly edges: Edge[];
  /** point edge k elsewhere, with new arguments */
  setEdge<T>(this: T, k: number, to: Edge): T;
}
export interface EdgesShape {
  ops: {
    arg: { args: 0; attrs: {} };
    jump: { args: '*'; attrs: {} };
    br: { args: '*'; attrs: { hint: 'any?' } };
    switch: { args: '*'; attrs: { cases: 'any' } };
    ret: { args: '*'; attrs: {} };
    trap: { args: 0; attrs: {} };
  };
  value: EdgesValue;
  builder: EdgesBuilder;
}

/**
 * Blocks with parameters instead of phis, as MLIR, Cranelift and the book's Host IR have them. A terminator passes
 * each target block its arguments; the arguments are ordinary uses of the terminator (after its own operands), so use
 * lists, replaceWith and the interpreter need nothing special. The terminators: jump, br (condition, then, else, an
 * optional hint), switch (a value, cases [[k, edge]], a default edge), ret (0 or 1 values), trap.
 */
export const edges: Fragment<EdgesShape> = new Fragment('edges')
  .define(ir => {
    ir.hasBlocks = true;
    if (!ir.ops().has('arg')) ir.op('arg'); // a block parameter: its place among block.params is its index
    ir.op('jump', { args: '*', terminator: true, control: () => 0 });
    ir.op('br', { args: '*', attrs: { hint: 'any?' }, terminator: true, control: ([c]) => (c ? 0 : 1) });
    ir.op('switch', {
      args: '*',
      attrs: { cases: 'any' },
      terminator: true,
      control: ([x], _, __, v) => {
        const k = v.attrs.cases.indexOf(x);
        return k < 0 ? v.attrs.cases.length : k;
      },
      format: v => {
        const e = (v.edges as Edge[]).map(({ block, args }) => `${block.name}(${args.map(a => a.ref).join(', ')})`);
        const cases = (v.attrs.cases as unknown[]).map((k, i) => `${k} -> ${e[i]}`).join(', ');
        return `switch ${v.own[0].ref} [${cases}], ${e[e.length - 1]}`;
      },
    });
    ir.op('ret', { args: '*', terminator: true, control: a => ({ ret: a[0] }) });
    ir.op('trap', {
      terminator: true,
      control: () => {
        throw new TkError('trap');
      },
    });
  })
  .builder({
    params(block: Block<any>, n: number, opts: { ids?: number[] } = {}) {
      target(this, block);
      return Array.from({ length: n }, (_, i) =>
        this.fn._create(this.ir.ops().get('arg'), [], {}, { block, id: opts.ids?.[i], by: this._by, origin: this._origin }),
      );
    },
    jump(to: Edge) {
      const e = edgeOf(this, to, 'jump');
      this._make(this.ir.ops().get('jump'), [...e.args], { targets: [e.block], edgeArgc: [e.args.length] });
      return this.self;
    },
    br(cond: Value<any>, then: Edge, otherwise: Edge, hint?: unknown) {
      const t = edgeOf(this, then, 'br'),
        e = edgeOf(this, otherwise, 'br');
      this._make(this.ir.ops().get('br'), [cond, ...t.args, ...e.args, ...(hint === undefined ? [] : [{ hint }])], {
        targets: [t.block, e.block],
        edgeArgc: [t.args.length, e.args.length],
      });
      return this.self;
    },
    switch(x: Value<any>, cases: [unknown, Edge][], dflt: Edge) {
      const es = cases.map(([, e]) => edgeOf(this, e, 'switch'));
      const d = edgeOf(this, dflt, 'switch');
      this._make(this.ir.ops().get('switch'), [x, ...es.flatMap(e => e.args), ...d.args, { cases: cases.map(([k]) => k) }], {
        targets: [...es.map(e => e.block), d.block],
        edgeArgc: [...es.map(e => e.args.length), d.args.length],
      });
      return this.self;
    },
    ret(...xs: Value<any>[]) {
      this._make(this.ir.ops().get('ret'), xs);
      return this.self;
    },
    trap() {
      this._make(this.ir.ops().get('trap'), []);
      return this.self;
    },
    branch(kind: string, own: Value<any>[], edges: Edge[], attrs?: Record<string, unknown>) {
      const op = this.ir.ops().get(kind);
      if (!op.terminator) throw new TypeError(`branch: ${kind} is not a terminator of ${this.ir.name}`);
      if (!Array.isArray(own) || !Array.isArray(edges))
        throw new TypeError(`branch(kind, own, edges, attrs?) takes arrays of operands and of edges (block.to(...args))`);
      const es = edges.map(e => edgeOf(this, e, kind));
      this._make(op, [...own, ...es.flatMap(e => e.args), ...(attrs === undefined ? [] : [attrs])], {
        targets: es.map(e => e.block),
        edgeArgc: es.map(e => e.args.length),
      });
      return this.self;
    },
  })
  .op({
    get own(): Value<any>[] {
      const n = this.edgeArgc ? this.edgeArgc.reduce((a: number, b: number) => a + b, 0) : 0;
      return this.args.slice(0, this.args.length - n);
    },
    get edges(): Edge[] {
      const argc = this.edgeArgc;
      if (!argc) return [];
      let at = this.own.length;
      return this.targets!.map((block, k) => ({ block, args: this.args.slice(at, (at += argc[k])) }));
    },
    setEdge(k: number, to: Edge) {
      const fn = this.fn;
      fn._writable();
      const e = edgeOf({ fn }, to, 'setEdge');
      const targets = this.targets!,
        argc = this.edgeArgc!;
      if (!(k >= 0 && k < targets.length)) throw new TypeError(`${this.kind} has ${targets.length} edges: no edge ${k}`);
      let at = this.own.length;
      for (let i = 0; i < k; i++) at += argc[i];
      // the arguments after `at` move: their uses are recorded again (addUse)
      removeUsesFrom(this, at);
      this.args.splice(at, argc[k], ...e.args);
      addUsesFrom(this, at);
      const retarget = targets[k] !== e.block;
      if (retarget && this.block) {
        countEdge(this.block, targets[k], -1);
        countEdge(this.block, e.block, 1);
      }
      targets[k] = e.block;
      argc[k] = e.args.length;
      const by = currentBy();
      this._history.push({ by, what: `edge ${k} set to ${e.block.name}` });
      // only a new target changes the control flow (cfgRevision, preds)
      fn._log(by, retarget ? 'set-edge' : 'set-arg', this);
      return this;
    },
  }) as any;

// ------------------------------------------------------------------ machine
export interface MachineValue {
  /** the physical register (REGS), else the value's virtual name */
  readonly reg: string;
}
export interface MachineShape {
  ops: {};
  value: MachineValue;
  builder: {};
}

/** virtual registers (a value's own name, or what a 'reg' side table says) and assembly templates for the cfg ops */
export const machine: Fragment<MachineShape> = new Fragment('machine')
  .define(ir => {
    ir.machine = { asm: { br: 'j {t0}', cbr: ['bnez {0}, {t0}', 'j {t1}'], ret: ['mv a0, {0}', 'ret'] } };
  })
  .op({
    get reg(): string {
      return REGS.get(this) ?? this.ref;
    },
  }) as any;
