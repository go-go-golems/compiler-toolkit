import type { AnyBuilder, AnyValue, Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { COLD } from '@go-go-golems/ctk-mid';
import { checkedRuntime, fieldOffset } from '../rtq/classes.ts';
import type { Rt } from '../rtq/lib.ts';
import type { Rep } from '../tjs.ts';
import type { WholeLowering } from './lower.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

// Exceptions (design-doc/01 §5.7): an op that may throw returns the `exception` root (or, with a machine result, leaves
// pending_exception set); after it, a test branches to the handler when the op is inside a try (ign ends such a block
// with `catch_branch handler, continuation`) and otherwise to the function's cold propagation block, which returns the
// `exception` root to the caller.
export function lowerExits(rt: Rt, f: AnyFn, w: WholeLowering, start: Map<Block, Block>, of: (v: V) => V) {
  const b = rt.b as B;
  const m = rt.module;
  const next = () => ++conts;
  const throws = checkedRuntime().throws;

  const edge = (e: { block: Block; args: V[] }) => start.get(e.block)!.to(...e.args.map(of));
  let propagate: Block | null = null;
  let conts = 0;
  // what the function returns when it throws: the `exception` root, or with an untagged result a zero (the pending
  // exception says it threw; CTK-JS-013 design-doc/01 §3.4)
  const result = f.meta.result as Rep;
  const thrown = (): V => (result === 'tagged' ? rt.root('exception') : result === 'float64' ? rt.float64(0) : rt.int32(0));
  /** the handler edge of the block being lowered, when it ends with catch_branch */
  let handler: (() => unknown) | null = null;
  /** after an op that may have thrown: to the handler, or out of the function */
  const guard = (threw: V): void => {
    const cont = b.block(`ok${++conts}`) as Block;
    if (handler) b.br(threw, handler(), cont.to());
    else {
      if (!propagate) {
        propagate = b.block('propagate') as Block;
        COLD.set(propagate, true);
      }
      b.br(threw, propagate.to(), cont.to());
    }
    b.at(cont);
  };
  const threwTagged = (r: V): V => rt.compareTagged('eq', r, rt.root('exception'));

  /** a guard (CTK-JS-014): to the resume block its bailout_state names, with the state's values, when c is not zero */
  const bailIf = (c0: V, state: V, counted = true): void => {
    const c = counted && w.forced?.(w.guards.n++) ? rt.int32(1) : c0;
    const cont = b.block(`ok${++conts}`) as Block;
    if (COLD.has(b.current as Block)) COLD.set(cont, true);
    const resume = start.get(f.block(state.attrs.to as string))!.to(...(state.args as V[]).map(of));
    if (w.counters === null) b.br(c, resume, cont.to());
    else {
      // S7: the state's counter incremented on the way to its resume block
      const count = b.block(`count${conts}`) as Block;
      COLD.set(count, true);
      b.br(c, count.to(), cont.to());
      b.at(count);
      const at = rt.element(rt.taggedConst(w.counters), fieldOffset('ByteArray', 'bytes'), rt.int32(4 * w.stateIndex.get(state)!), 1);
      rt.store(at, 'i32', b['i32.add'](rt.load(at, 'i32'), rt.int32(1)));
      b.jump(resume);
    }
    b.at(cont);
  };
  /** a slow path's bailout (CTK-JS-018 §4.6): always to the state's resume block; `x` the value the code that follows
   * (unreached) takes */
  const bailOut = (state: V, x: V): V => {
    bailIf(rt.int32(1), state, false);
    return x;
  };
  /** whether forced bailouts make the next guard fail (a check whose every path must then bail out) */
  const forcedNext = (): boolean => !!w.forced?.(w.guards.n++);

  /** a call of a builtin; when it may throw, the test after it */
  const builtin = (name: string, ...args: V[]): V => {
    const r = rt.call(name, ...args);
    if (throws.has(name)) guard(m.sig(name).results[0] === m.tagged ? threwTagged(r) : rt.hasPending());
    return r;
  };
  const enter = (block: Block) => {
    const term = block.terminator as V | undefined;
    handler = term && term.kind === 'catch_branch' ? () => edge(term.edges[0]) : null;
  };
  const finish = () => { if (propagate) b.at(propagate).ret(thrown()); };
  return { enter, edge, next, guard, thrown, threwTagged, bailIf, bailOut, forcedNext, builtin, finish };
}
export type Exits = ReturnType<typeof lowerExits>;
