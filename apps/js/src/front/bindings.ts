import { CONTEXT_REG } from './assembler.ts';
import { isLexical } from './scopes.ts';
import type { Scope, Variable } from './scopes.ts';
import type { Node } from './syntax.ts';
import type { FunctionGenerator } from './generate.ts';

export type BindingsContext = Pick<FunctionGenerator,
  | 'a' | 'asm' | 'closure' | 'ctx' | 'emit' | 'fn' | 'id'
  | 'mark' | 'reset' | 'scope' | 'scopeConstant' | 'slot' | 'str' | 'temp'
  | 'temps'
>;

/** a scope's lexical bindings start as the hole (a new context's slots are undefined) */
export function initLexical(g: BindingsContext, s: Scope): void {
  for (const v of s.vars.values()) {
    if (!isLexical(v)) continue;
    g.emit('LdaTheHole');
    storeVar(g, v);
  }
}

/** the function declarations of a statement list, made at its start */
export function hoistFunctions(g: BindingsContext, body: Node[]): void {
  for (const st of body) {
    if (st.type !== 'FunctionDeclaration') continue;
    g.closure(st);
    const v = g.a.refs.get(st.id);
    if (v) storeVar(g, v);
  }
}

// ---- scopes and contexts
export function enterScope(g: BindingsContext, s: Scope | undefined, body: Node[] = []): Scope {
  const outer = g.scope;
  if (!s) return outer;
  if (s.hasContext) {
    const saved = g.temp();
    g.emit('CreateBlockContext', g.scopeConstant(s, s.kind === 'catch' ? 'CATCH_SCOPE' : 'BLOCK_SCOPE'));
    g.emit('PushContext', saved);
    g.ctx.push({ scope: s, saved });
  }
  g.scope = s;
  initLexical(g, s);
  hoistFunctions(g, body);
  return outer;
}

export function exitScope(g: BindingsContext, s: Scope | undefined, outer: Scope): void {
  if (s?.hasContext) {
    const c = g.ctx.pop()!;
    g.emit('PopContext', c.saved);
  }
  g.scope = outer;
}

/** contexts down to `depth` entries of g.ctx */
export function popContextsTo(g: BindingsContext, depth: number): void {
  if (g.ctx.length > depth) g.emit('PopContext', g.ctx[depth].saved);
}

/** how many contexts are between the current scope's and `target`'s */
function depthTo(g: BindingsContext, target: Scope): number {
  let d = 0;
  for (let s: Scope | null = g.scope; s; s = s.parent) {
    if (s === target) return d;
    if (s.hasContext) d++;
  }
  throw new Error(`${g.id}: a binding's scope is not around its reference`);
}

/** a new context for the next iteration, with the values of the current one (CreatePerIterationEnvironment) */
export function copyIteration(g: BindingsContext, s: Scope): void {
  if (!s.hasContext) return;
  const m = g.mark();
  const vars = [...s.vars.values()].filter(v => v.location?.kind === 'context');
  const held = vars.map(v => {
    const r = g.temp();
    loadVar(g, v);
    g.emit('Star', r);
    return r;
  });
  const c = g.ctx[g.ctx.length - 1];
  g.emit('PopContext', c.saved);
  g.emit('CreateBlockContext', g.scopeConstant(s, 'BLOCK_SCOPE'));
  g.emit('PushContext', c.saved);
  vars.forEach((v, i) => {
    g.emit('Ldar', held[i]);
    storeVar(g, v);
  });
  g.reset(m);
}

// ---- bindings
function immutable(g: BindingsContext, v: Variable): boolean {
  return !v.assigned && v.kind !== 'var' && v.kind !== 'arguments';
}

export function loadVar(g: BindingsContext, v: Variable): void {
  const loc = v.location!;
  if (loc.kind === 'register') return g.emit('Ldar', loc.operand);
  const depth = depthTo(g, v.scope);
  const imm = immutable(g, v);
  if (depth === 0) g.emit(imm ? 'LdaImmutableCurrentContextSlot' : 'LdaCurrentContextSlot', loc.slot);
  else g.emit(imm ? 'LdaImmutableContextSlot' : 'LdaContextSlot', CONTEXT_REG, loc.slot, depth);
}

/** the accumulator into a binding, kept in the accumulator */
export function storeVar(g: BindingsContext, v: Variable): void {
  const loc = v.location!;
  if (loc.kind === 'register') return g.emit('Star', loc.operand);
  const depth = depthTo(g, v.scope);
  if (depth === 0) g.emit('StaCurrentContextSlot', loc.slot);
  else g.emit('StaContextSlot', CONTEXT_REG, loc.slot, depth);
}

function holeCheck(g: BindingsContext, id: Node): void {
  if (g.a.holeChecks.has(id)) g.emit('ThrowReferenceErrorIfHole', g.str(id.name));
}

export function loadIdentifier(g: BindingsContext, id: Node, insideTypeof = false): void {
  const v = g.a.refs.get(id);
  if (v === undefined) throw new Error(`${g.id}: identifier ${id.name} at ${id.start} was not resolved`);
  if (v === null) {
    const slot = g.a.root.node.importSlots?.get(id.name);
    if (slot !== undefined) return g.emit('LdaModuleVariable', slot, 0);
    if (id.name === 'undefined') return g.emit('LdaUndefined');
    g.asm.position(id.start);
    return g.emit(insideTypeof ? 'LdaGlobalInsideTypeof' : 'LdaGlobal', g.str(id.name), g.slot());
  }
  loadVar(g, v);
  holeCheck(g, id);
}

/** the accumulator into the binding `id` names, kept in the accumulator: its initialization, or an assignment */
export function storeIdentifier(g: BindingsContext, id: Node, init: boolean): void {
  const v = g.a.refs.get(id);
  if (v === undefined) throw new Error(`${g.id}: identifier ${id.name} at ${id.start} was not resolved`);
  if (v === null) {
    if (g.a.root.node.importSlots?.has(id.name)) return throwError(g, 'TypeError', 'Assignment to import.');
    const m = g.mark();
    const t = g.temp();
    g.emit('Star', t);
    g.asm.position(id.start);
    g.emit('StaGlobal', g.str(id.name), g.slot());
    g.emit('Ldar', t);
    g.reset(m);
    return;
  }
  if (!init) {
    if (isLexical(v) && g.a.holeChecks.has(id)) {
      const m = g.mark();
      const t = g.temp();
      g.emit('Star', t);
      loadVar(g, v);
      holeCheck(g, id);
      g.emit('Ldar', t);
      g.reset(m);
    }
    if (v.kind === 'const' || (v.kind === 'callee' && g.fn.strict)) return throwError(g, 'TypeError', 'Assignment to constant variable.');
    if (v.kind === 'callee') return;
  }
  storeVar(g, v);
}

/** `throw new <ctor>(message)` with the global constructor */
function throwError(g: BindingsContext, ctor: string, message: string): void {
  const m = g.mark();
  const [c, msg] = g.temps(2);
  g.emit('LdaGlobal', g.str(ctor), g.slot());
  g.emit('Star', c);
  g.emit('LdaConstant', g.str(message));
  g.emit('Star', msg);
  g.emit('Ldar', c);
  g.emit('Construct', c, msg, 1, g.slot());
  g.emit('Throw');
  g.reset(m);
}
