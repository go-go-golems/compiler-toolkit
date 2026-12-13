import type { ControlContext } from './control.ts';
import type { IteratorContext } from './iterator.ts';
import { Label } from './assembler.ts';
import type { Scope } from './scopes.ts';
import type { Node } from './syntax.ts';
import { copyIteration, enterScope, exitScope, initLexical } from './bindings.ts';
import { tryFinally } from './control.ts';
import { closeIterator, getIterator, iteratorStep, jumpLoop } from './iterator.ts';
import type { FunctionGenerator, Control } from './generate.ts';

type Context = ControlContext & IteratorContext & Pick<FunctionGenerator,
  | 'declaration' | 'effect' | 'jumpIfFalse' | 'statement'
>;

// ---- loops
function loop(g: Context, labels: string[], body: (c: Control & { kind: 'breakable' }) => void): void {
  const c: Control & { kind: 'breakable' } = { kind: 'breakable', labels, loop: true, breakL: new Label(), continueL: new Label(), ctxDepth: g.ctx.length, continueDepth: g.ctx.length, plain: true };
  g.control.push(c);
  g.loopDepth++;
  body(c);
  g.loopDepth--;
  g.control.pop();
  g.bind(c.breakL);
}

export function whileLoop(g: Context, n: Node, labels: string[]): void {
  loop(g, labels, c => {
    const header = new Label();
    g.bind(header);
    g.jumpIfFalse(n.test, c.breakL);
    g.statement(n.body);
    g.bind(c.continueL!);
    jumpLoop(g, header);
  });
}

export function doWhileLoop(g: Context, n: Node, labels: string[]): void {
  loop(g, labels, c => {
    const header = new Label();
    g.bind(header);
    g.statement(n.body);
    g.bind(c.continueL!);
    g.jumpIfFalse(n.test, c.breakL);
    jumpLoop(g, header);
  });
}

export function forLoop(g: Context, n: Node, labels: string[]): void {
  const s = g.a.scopeOf.get(n);
  const m = g.mark();
  const breakDepth = g.ctx.length;
  const outer = enterScope(g, s);
  if (n.init?.type === 'VariableDeclaration') g.declaration(n.init);
  else if (n.init) g.effect(n.init);
  if (s) copyIteration(g, s);
  const exit = new Label();
  // a break leaves the loop's context (it pops it itself, then lands after the normal exit's pop); a continue stays in it
  const c: Control & { kind: 'breakable' } = { kind: 'breakable', labels, loop: true, breakL: new Label(), continueL: new Label(), ctxDepth: breakDepth, continueDepth: g.ctx.length, plain: true };
  g.control.push(c);
  g.loopDepth++;
  const header = new Label();
  g.bind(header);
  if (n.test) g.jumpIfFalse(n.test, exit);
  g.statement(n.body);
  g.bind(c.continueL!);
  if (s) copyIteration(g, s);
  if (n.update) g.effect(n.update);
  jumpLoop(g, header);
  g.loopDepth--;
  g.control.pop();
  g.bind(exit);
  exitScope(g, s, outer);
  g.bind(c.breakL);
  g.reset(m);
}

/** the start of a for-in or for-of iteration: the value in the accumulator into the left side, in a context of its
 * own when a closure captures the binding (`saved`: the register for the context around); returns what ends it */
function eachStart(g: Context, n: Node, s: Scope | undefined, saved: number): () => void {
  const outer = g.scope;
  const left = n.left;
  if (s?.hasContext) {
    const m = g.mark();
    const v = g.temp();
    g.emit('Star', v);
    g.emit('CreateBlockContext', g.scopeConstant(s, 'BLOCK_SCOPE'));
    g.emit('PushContext', saved);
    g.ctx.push({ scope: s, saved });
    g.scope = s;
    initLexical(g, s);
    g.emit('Ldar', v);
    g.reset(m);
  } else if (s) g.scope = s;
  if (left.type === 'VariableDeclaration') g.assign(left.declarations[0].id, left.kind === 'var' ? 'var' : 'init');
  else g.assign(left, 'assign');
  return () => {
    if (s?.hasContext) {
      g.ctx.pop();
      g.emit('PopContext', saved);
    }
    g.scope = outer;
  };
}

export function forIn(g: Context, n: Node, labels: string[]): void {
  const s = g.a.scopeOf.get(n);
  const m = g.mark();
  const [obj, cacheType, cacheArray, cacheLength, index] = g.temps(5);
  const saved = s?.hasContext ? g.temp() : 0;
  const exit = new Label();
  g.expr(n.right);
  g.emit('JumpIfUndefinedOrNull', exit);
  g.emit('ToObject', obj);
  g.emit('ForInEnumerate', obj);
  const slot = g.slot();
  g.emit('ForInPrepare', cacheType, slot);
  void cacheArray;
  g.emit('LdaZero');
  g.emit('Star', index);
  loop(g, labels, c => {
    const header = new Label();
    g.bind(header);
    g.emit('ForInContinue', index, cacheLength);
    g.emit('JumpIfFalse', c.breakL);
    g.emit('ForInNext', obj, index, cacheType, slot);
    g.emit('JumpIfUndefined', c.continueL!);
    const end = eachStart(g, n, s, saved);
    g.statement(n.body);
    end();
    g.bind(c.continueL!);
    g.emit('ForInStep', index);
    g.emit('Star', index);
    jumpLoop(g, header);
  });
  g.bind(exit);
  g.reset(m);
}

export function forOf(g: Context, n: Node, labels: string[]): void {
  const s = g.a.scopeOf.get(n);
  const m = g.mark();
  const obj = g.temp();
  g.expr(n.right);
  g.emit('Star', obj);
  const [iter, next] = getIterator(g, obj, n.await);
  const [done, result] = g.temps(2);
  const saved = s?.hasContext ? g.temp() : 0;
  g.emit('LdaFalse');
  g.emit('Star', done);
  tryFinally(g,
    () => {
      loop(g, labels, c => {
        const header = new Label();
        g.bind(header);
        g.emit('LdaTrue');
        g.emit('Star', done);
        iteratorStep(g, iter, next, result, n.await ? n : undefined);
        g.emit('JumpIfToBooleanTrue', c.breakL);
        g.emit('GetNamedProperty', result, g.str('value'), g.slot());
        g.emit('Star', result);
        g.emit('LdaFalse');
        g.emit('Star', done);
        g.emit('Ldar', result);
        const end = eachStart(g, n, s, saved);
        g.statement(n.body);
        end();
        g.bind(c.continueL!);
        jumpLoop(g, header);
      });
    },
    token => closeIterator(g, iter, done, token, n.await ? n : undefined),
  );
  g.reset(m);
}
