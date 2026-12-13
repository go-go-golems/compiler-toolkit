import { CONTEXT_REG, Label } from './assembler.ts';
import type { Node } from './syntax.ts';
import type { FunctionGenerator } from './generate.ts';

export type IteratorContext = Pick<FunctionGenerator,
  | 'asm' | 'bind' | 'emit' | 'loopDepth' | 'mark' | 'reset' | 'slot'
  | 'str' | 'suspend' | 'temps'
>;

export function jumpLoop(g: IteratorContext, header: Label): void {
  g.emit('JumpLoop', header, Math.min(g.loopDepth, 127), g.slot());
}

/** the iterator of the value in register `obj`: [iterator, next] */
export function getIterator(g: IteratorContext, obj: number, async = false): [number, number] {
  const [iter, next] = g.temps(2);
  g.emit('GetIterator', obj, g.slot(), g.slot());
  if (async) g.asm.code[g.asm.code.length - 1].symbols[0] = 'async';
  g.emit('Star', iter);
  g.emit('GetNamedProperty', iter, g.str('next'), g.slot());
  g.emit('Star', next);
  return [iter, next];
}

/** one step: `next()`'s result into `result`, checked to be an object; then its `done` in the accumulator */
export function iteratorStep(g: IteratorContext, iter: number, next: number, result: number, awaitAt?: Node): void {
  const ok = new Label();
  g.emit('CallProperty0', next, iter, g.slot());
  if (awaitAt) g.suspend(awaitAt, 'await');
  g.emit('Star', result);
  g.emit('JumpIfJSReceiver', ok);
  g.asm.emitRuntime('CallRuntime', 'ThrowIteratorResultNotAnObject', result, 1);
  g.bind(ok);
  g.emit('GetNamedProperty', result, g.str('done'), g.slot());
}

/** V8's BuildFinalizeIteration: unless the iteration is done, call the iterator's `return`; after a throw, whatever
 * it does is ignored */
export function closeIterator(g: IteratorContext, iter: number, done: number, token: number, awaitAt?: Node): void {
  const m = g.mark();
  const end = new Label();
  const [ctx, method, res] = g.temps(3);
  g.emit('Ldar', done);
  g.emit('JumpIfToBooleanTrue', end);
  g.emit('Mov', CONTEXT_REG, ctx);
  const from = new Label();
  const to = new Label();
  const handler = new Label();
  g.bind(from);
  g.emit('GetNamedProperty', iter, g.str('return'), g.slot());
  g.emit('JumpIfUndefinedOrNull', end);
  g.emit('Star', method);
  g.emit('CallProperty0', method, iter, g.slot());
  if (awaitAt) g.suspend(awaitAt, 'await');
  g.emit('JumpIfJSReceiver', end);
  g.emit('Star', res);
  g.asm.emitRuntime('CallRuntime', 'ThrowIteratorResultNotAnObject', res, 1);
  g.bind(to);
  g.emit('Jump', end);
  g.bind(handler);
  g.emit('Star', res);
  g.emit('LdaZero');
  g.emit('TestReferenceEqual', token);
  g.emit('JumpIfTrue', end);
  g.emit('Ldar', res);
  g.emit('ReThrow');
  g.bind(end);
  g.asm.handler(from, to, handler, ctx);
  g.reset(m);
}
