import type { BindingsContext } from './bindings.ts';
import { CONTEXT_REG, Label } from './assembler.ts';
import type { Node } from './syntax.ts';
import { enterScope, exitScope, popContextsTo } from './bindings.ts';
import type { FunctionGenerator, Control, Command } from './generate.ts';

export type ControlContext = BindingsContext & Pick<FunctionGenerator,
  | 'assign' | 'bind' | 'block' | 'control' | 'expr' | 'refuse' | 'statements'
>;

export function switchStatement(g: ControlContext, n: Node, labels: string[]): void {
  const m = g.mark();
  const tag = g.temp();
  g.expr(n.discriminant);
  g.emit('Star', tag);
  const s = g.a.scopeOf.get(n);
  const stmts = n.cases.flatMap((k: Node) => k.consequent);
  const c: Control = { kind: 'breakable', labels, loop: false, breakL: new Label(), continueL: null, ctxDepth: g.ctx.length, continueDepth: g.ctx.length, plain: true };
  const outer = enterScope(g, s, stmts);
  const bodies = n.cases.map(() => new Label());
  let dflt: Label | null = null;
  n.cases.forEach((k: Node, i: number) => {
    if (!k.test) return void (dflt = bodies[i]);
    g.expr(k.test);
    g.emit('TestEqualStrict', tag, g.slot());
    g.emit('JumpIfTrue', bodies[i]);
  });
  const end = new Label();
  g.emit('Jump', dflt ?? end);
  g.control.push(c);
  n.cases.forEach((k: Node, i: number) => {
    g.bind(bodies[i]);
    g.statements(k.consequent);
  });
  g.control.pop();
  g.bind(end);
  exitScope(g, s, outer);
  g.bind(c.breakL);
  g.reset(m);
}

// ---- break, continue, return through finally blocks and contexts
export function jumpOut(g: ControlContext, kind: 'break' | 'continue', label: string | null, n: Node): void {
  for (let i = g.control.length - 1; i >= 0; i--) {
    const c = g.control[i];
    if (c.kind === 'finally') {
      const target = findTarget(g, kind, label, i - 1, n);
      return defer(g, c, { kind, target });
    }
    if (matches(c, kind, label)) {
      popContextsTo(g, kind === 'break' ? c.ctxDepth : (c as { continueDepth: number }).continueDepth);
      return g.emit('Jump', kind === 'break' ? c.breakL : c.continueL!);
    }
  }
  g.refuse(`a ${kind} without a target`, n);
}

function matches(c: Control, kind: 'break' | 'continue', label: string | null): boolean {
  if (c.kind !== 'breakable') return false;
  if (label !== null) return c.labels.includes(label) && (kind === 'break' || c.loop);
  return kind === 'break' ? c.plain : c.loop;
}

function findTarget(g: ControlContext, kind: 'break' | 'continue', label: string | null, from: number, n: Node): Control {
  for (let i = from; i >= 0; i--) if (matches(g.control[i], kind, label)) return g.control[i];
  g.refuse(`a ${kind} without a target`, n);
}

/** a command through a finally block: the token says which, then on to the block */
function defer(g: ControlContext, c: Control & { kind: 'finally' }, cmd: Command): void {
  let k = c.commands.findIndex(x => x.kind === cmd.kind && (x.kind === 'return' || (cmd.kind !== 'return' && (x as { target: Control }).target === cmd.target)));
  if (k < 0) k = c.commands.push(cmd) - 1;
  popContextsTo(g, c.ctxDepth);
  g.emit('LdaSmi', k + 1);
  g.emit('Star', c.token);
  g.emit('Jump', c.entry);
}

/** return the accumulator: through the finally blocks around */
export function doReturn(g: ControlContext): void {
  for (let i = g.control.length - 1; i >= 0; i--) {
    const c = g.control[i];
    if (c.kind !== 'finally') continue;
    g.emit('Star', c.result);
    return defer(g, c, { kind: 'return' });
  }
  g.emit('Return');
}

// ---- exceptions
export function tryStatement(g: ControlContext, n: Node): void {
  if (n.finalizer) {
    tryFinally(g,
      () => (n.handler ? tryCatch(g, n) : g.block(n.block)),
      () => g.block(n.finalizer),
    );
  } else tryCatch(g, n);
}

function tryCatch(g: ControlContext, n: Node): void {
  const m = g.mark();
  const ctxReg = g.temp();
  g.emit('Mov', CONTEXT_REG, ctxReg);
  const from = new Label();
  const to = new Label();
  const handler = new Label();
  const end = new Label();
  g.bind(from);
  g.block(n.block);
  g.bind(to);
  g.emit('Jump', end);
  g.bind(handler);
  const exc = g.temp();
  g.emit('Star', exc);
  g.emit('LdaTheHole');
  g.emit('SetPendingMessage');
  const h = n.handler;
  const s = g.a.scopeOf.get(h)!;
  const outer = g.scope;
  if (s.hasContext && h.param?.type === 'Identifier') {
    const saved = g.temp();
    g.emit('CreateCatchContext', exc, g.scopeConstant(s, 'CATCH_SCOPE'));
    g.emit('PushContext', saved);
    g.ctx.push({ scope: s, saved });
    g.scope = s;
  } else {
    enterScope(g, s);
    if (h.param) {
      g.emit('Ldar', exc);
      g.assign(h.param, 'init');
    }
  }
  g.block(h.body);
  exitScope(g, s, outer);
  g.bind(end);
  g.asm.handler(from, to, handler, ctxReg);
  g.reset(m);
}

/** V8's BuildTryFinally: the body, then the finally block, then what brought control there */
export function tryFinally(g: ControlContext, body: () => void, fin: (token: number) => void): void {
  const m = g.mark();
  const [token, result, ctxReg, message] = g.temps(4);
  g.emit('Mov', CONTEXT_REG, ctxReg);
  const c: Control & { kind: 'finally' } = { kind: 'finally', token, result, entry: new Label(), commands: [], ctxDepth: g.ctx.length };
  const from = new Label();
  const to = new Label();
  const handler = new Label();
  g.control.push(c);
  g.bind(from);
  body();
  g.bind(to);
  g.control.pop();
  // fallthrough: token -1
  g.emit('LdaSmi', -1);
  g.emit('Star', result);
  g.emit('Star', token);
  g.emit('Jump', c.entry);
  g.bind(handler);
  g.emit('Star', result);
  g.emit('LdaZero');
  g.emit('Star', token);
  g.bind(c.entry);
  g.emit('LdaTheHole');
  g.emit('SetPendingMessage');
  g.emit('Star', message);
  fin(token);
  g.emit('Ldar', message);
  g.emit('SetPendingMessage');
  const after = new Label();
  if (c.commands.length === 0) {
    g.emit('LdaZero');
    g.emit('TestReferenceEqual', token);
    g.emit('JumpIfFalse', after);
    g.emit('Ldar', result);
    g.emit('ReThrow');
  } else {
    const cases = [new Label(), ...c.commands.map(() => new Label())];
    g.emit('Ldar', token);
    g.asm.switchOnSmi(cases, 0);
    g.emit('Jump', after);
    g.bind(cases[0]);
    g.emit('Ldar', result);
    g.emit('ReThrow');
    c.commands.forEach((cmd, k) => {
      g.bind(cases[k + 1]);
      if (cmd.kind === 'return') {
        g.emit('Ldar', result);
        doReturn(g);
      } else {
        const target = cmd.target as Control & { kind: 'breakable' };
        // on outward from here: through outer finally blocks, or to the target
        const i = g.control.indexOf(target);
        let deferred = false;
        for (let j = g.control.length - 1; j > i; j--) {
          const o = g.control[j];
          if (o.kind === 'finally') {
            defer(g, o, cmd);
            deferred = true;
            break;
          }
        }
        if (!deferred) {
          popContextsTo(g, cmd.kind === 'break' ? target.ctxDepth : target.continueDepth);
          g.emit('Jump', cmd.kind === 'break' ? target.breakL : target.continueL!);
        }
      }
    });
  }
  g.bind(after);
  g.asm.handler(from, to, handler, ctxReg);
  g.reset(m);
}
