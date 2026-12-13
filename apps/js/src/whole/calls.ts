import type { AnyBuilder, AnyValue, Fn } from '@go-go-golems/compiler-toolkit';
import { fieldOffset } from '../rtq/classes.ts';
import type { Rt } from '../rtq/lib.ts';
import { tagged } from '../rtq/gc.ts';
import { callName, directName } from './abi.ts';
import { lowerConstruct, receiverRange } from '../ic/construct.ts';
import type { WholeLowering } from './lower.ts';
import type { Exits } from './exits.ts';

type V = AnyValue;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

/** The callee's representation determines how a pending exception is observed. */
export function lowerCall(rt: Rt, f: AnyFn, w: WholeLowering, exits: Exits, of: (v: V) => V, v: V): V {
  const { guard, threwTagged, builtin } = exits;
  const b = rt.b as B;
  const m = rt.module;
  const k = v.kind;
  const a = (i: number): V => of(v.args[i] as V);
  let r: V;
  if (k === 'runtime_call' && v.attrs.builtin === 'ConvertReceiver') {
    // a sloppy function's `this`: a JS receiver is its own, tested inline; the builtin (cold) for undefined, null
    // and primitives. Every inlined sloppy method starts with one (CTK-JS-017: sched's loop ran 14 of these calls)
    const x = a(0);
    const done = rt.label('receiver', [m.tagged]);
    const object = rt.label('receiver_object');
    const convert = rt.label('convert_receiver');
    rt.markCold(convert);
    rt.branch(rt.isSmi(x), convert, object);
    rt.bind(object);
    const [r0, r1] = receiverRange();
    const same = rt.label('receiver_same');
    rt.branch(rt.inRange(rt.loadInt32Field(rt.loadMap(x), fieldOffset('Map', 'instanceType')), r0, r1), same, convert);
    rt.bind(same);
    rt.goto(done, x);
    rt.bind(convert);
    rt.goto(done, builtin('ConvertReceiver', x));
    r = rt.bind(done)[0];
  } else if (k === 'runtime_call') {
    const name = v.attrs.builtin as string;
    if (m.sig(name).results[0] !== m.tagged) throw new Error(`${f.name}: runtime_call ${name} does not give a tagged value`);
    r = builtin(name, ...(v.args as V[]).map(of));
  } else if (k === 'iteration_guard') {
    // A slow call can return true and mutate the receiver. Keep the
    // descriptor proof separate from the observed JavaScript result.
    const slow = rt.label('no_field');
    const done = rt.label('descriptor', [m.tagged]);
    rt.markCold(slow);
    rt.branchOut(rt.compareTagged('ne', a(0), rt.taggedConst(w.ic.functionOf('FunctionPrototypeCall'))), slow);
    rt.branchOut(rt.compareTagged('ne', a(1), rt.taggedConst(w.ic.functionOf('ObjectPrototypeHasOwnProperty'))), slow);
    rt.goto(done, v.args.length === 6 ? builtin('IterationStableField', a(2), a(3), a(4), a(5))
      : builtin('IterationField', a(2), a(3), a(4)));
    rt.bind(slow);
    rt.goto(done, rt.root('the_hole'));
    r = rt.bind(done)[0];
  } else if (k === 'guarded_own_call') {
    const slow = rt.label('ordinary_call');
    const done = rt.label('own', [m.tagged]);
    rt.markCold(slow);
    rt.branchOut(rt.compareTagged('eq', a(4), rt.root('the_hole')), slow);
    rt.goto(done, rt.oddball('true'));
    rt.bind(slow);
    const c = rt.callJS(a(0), a(1), [a(2), a(3)]);
    guard(threwTagged(c));
    rt.goto(done, c);
    r = rt.bind(done)[0];
  } else if (k === 'call_js') {
    const [callee, receiver, ...args] = (v.args as V[]).map(of);
    r = rt.callJS(callee, receiver, args);
    guard(threwTagged(r));
  } else if (k === 'construct_js') {
    const [callee, newTarget, ...args] = (v.args as V[]).map(of);
    // with the caches on, `new F` of an ordinary constructor allocates inline and calls F (CTK-JS-007 §5.8)
    r = w.ics ? lowerConstruct(rt, callee, newTarget, args, threwTagged, () => rt.callWithArguments('Construct', [callee, newTarget], args)) : rt.callWithArguments('Construct', [callee, newTarget], args);
    guard(threwTagged(r));
  } else if (k === 'call_direct') {
    const target = v.attrs.target as string;
    const args = (v.args as V[]).map(of);
    if (w.fns.get(target)!.meta.direct) {
      r = rt.call(directName(target), ...args);
      guard(v.rep === 'tagged' ? threwTagged(r) : rt.hasPending());
    } else {
      const [callee, receiver, ...rest] = args;
      r = rt.callWithArguments(callName(target), [callee, receiver, rt.oddball('undefined')], rest);
      guard(threwTagged(r));
    }
  }
  else throw new Error(`unexpected call ${k}`);
  return r;
}
