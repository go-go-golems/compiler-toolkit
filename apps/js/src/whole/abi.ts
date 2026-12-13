import type { AnyValue, Fn } from '@go-go-golems/compiler-toolkit';
import type { MidType } from '@go-go-golems/ctk-mid';
import { functionNameOf } from '../program.ts';
import { ABORT } from '../rtq/globals.ts';
import { RuntimeModule } from '../rtq/module.ts';
import type { Rt } from '../rtq/lib.ts';
import { tagged } from '../rtq/gc.ts';
import type { Rep } from '../tjs.ts';

type V = AnyValue;
type AnyFn = Fn<any>;

/** the mid name of a JavaScript function's code (its uniform entry) */
export const callName = (f: string): string => `${f}#call`;
/** the mid name of a function's direct entry (CTK-JS-013 design-doc/01 §3.4): (closure, receiver, its declared
 * parameters, each at its representation) → its result at its representation */
export const directName = (f: string): string => `${f}#direct`;

/** the root stack's size: 128 Ki arguments in flight */
export const ROOT_STACK_BYTES = 1 << 20;
/** the heap's first size beyond the image and the root stack; memory.grow adds to it up to MAX_PAGES. 16 MiB since
 * CTK-JS-007: with 4 MiB a program that allocates short-lived objects collected every 4 MiB, and the collections were a
 * third of an allocation's cost (a loop of HeapNumbers: 44 ms at 4 MiB, 25 ms at 32 MiB, laptop) */
export const HEAP_BYTES = 16 << 20;
export const MAX_PAGES = 16384;

/** the JavaScript name of a function a closure names: its listing's name, or the name of one never compiled. V8's
 * listing prints a function's debug name, which for an anonymous function is the name its parser inferred from the
 * context (`obj.method`, `console.log.f`: identifiers joined by dots); such a function's `name` is empty (CTK-JS-004
 * design-doc/01 §13.10) */
export const jsName = (target: string, f?: AnyFn, declaration?: { name: string }): string =>
  functionNameOf((f?.meta.name as string | undefined) ?? declaration?.name ?? target);

export const midOf = (m: RuntimeModule, rep: Rep | undefined): MidType => (rep === 'tagged' ? m.tagged : rep === 'float64' ? 'f64' : 'i32');

/** a function's uniform entry, when it has a direct one (CTK-JS-013 design-doc/01 §3.4): the arguments read (undefined
 * past argc), the direct entry called, its result boxed; an exception it signalled by the pending exception alone
 * (an untagged result) becomes the `exception` root. A closed function with an untagged parameter is called only
 * directly: its uniform entry aborts, so that a wrong analysis fails loudly */
export function defineAdapter(rt: Rt, f: AnyFn, closure: V, receiver: V, argc: V, argv: V): void {
  const reps = (f.meta.reps as Rep[]).slice(2);
  if (reps.some(r => r !== 'tagged')) {
    rt.abort(ABORT.internal);
    return;
  }
  const args = reps.map((_, i) => tagged(rt.argument(argc, argv, rt.int32(i))));
  const r = rt.call(directName(f.name), tagged(closure), tagged(receiver), ...args);
  const result = f.meta.result as Rep;
  if (result === 'tagged') {
    rt.ret(r);
    return;
  }
  const threw = rt.label('threw');
  rt.markCold(threw);
  rt.branchOut(rt.hasPending(), threw);
  rt.ret(tagged(result === 'float64' ? rt.float64ToNumber(r) : result === 'int32' ? rt.numberFromInt32(r) : rt.booleanFrom(r)));
  rt.bind(threw);
  rt.ret(rt.root('exception'));
}
