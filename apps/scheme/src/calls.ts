import type { Binding, Core, Expr, Procedure } from './core.ts';

type Call = Extract<Expr, { kind: 'call' }>;

// A binding with a single lambda initializer can be called by name. A use
// as data still requires an object. A write anywhere invalidates the proof.
export function planCalls(core: Core) {
  const known = new Map<Binding, Procedure>();
  const written = new Set<Binding>();
  const escapes = new Set<Binding>();
  // Every body is lowered, including an unused initializer. The general
  // calling convention supplies the rest list even when there are no calls.
  const boxed = new Set(core.procedures.filter(fn => fn.rest));
  const sites = new Set<Procedure>();
  const calls = new Map<Call, Procedure | undefined>();
  const edges = new Map<Procedure, Set<Procedure>>();
  const exact = (call: Call, fn: Procedure) =>
    !call.spread && !fn.rest && call.args.length === fn.params.length;

  function visit(e: Expr, owner?: Procedure, operator?: Call, init?: Binding) {
    switch (e.kind) {
      case 'literal': case 'constant': break;
      case 'get':
        if (!operator) escapes.add(e.binding);
        break;
      case 'set':
        written.add(e.binding);
        visit(e.value, owner);
        break;
      case 'if':
        visit(e.test, owner);
        visit(e.yes, owner);
        visit(e.no, owner);
        break;
      case 'begin': for (const item of e.items) visit(item, owner); break;
      case 'primitive': for (const arg of e.args) visit(arg, owner); break;
      case 'let': {
        // In a recursive group, user code in an earlier initializer could
        // observe the still uninitialized cell of a later procedure.
        let prefix = true;
        for (const { binding, value } of e.inits) {
          if (e.recursive && value.kind !== 'lambda') prefix = false;
          visit(value, owner, undefined, prefix ? binding : undefined);
        }
        visit(e.body, owner);
        break;
      }
      case 'lambda': {
        const fn = core.procedures[e.code];
        // Primitive wrappers may have several independent creation sites.
        if (sites.has(fn)) boxed.add(fn);
        sites.add(fn);
        if (init) known.set(init, fn);
        else if (!operator || !exact(operator, fn)) boxed.add(fn);
        if (owner) edges.get(fn)!.add(owner);
        break;
      }
      case 'call':
        calls.set(e, owner);
        visit(e.operator, owner, e);
        for (const arg of e.args) visit(arg, owner);
        break;
    }
  }
  for (const fn of core.procedures) edges.set(fn, new Set());
  visit(core.main);
  for (const fn of core.procedures) visit(fn.body, fn);
  for (const [binding, fn] of known) {
    if (escapes.has(binding) || written.has(binding)) boxed.add(fn);
    if (written.has(binding)) known.delete(binding);
  }
  const targets = new Map<Call, Procedure>();
  for (const call of calls.keys()) {
    const op = call.operator;
    const fn = op.kind === 'get' ? known.get(op.binding) : op.kind === 'lambda' ? core.procedures[op.code] : undefined;
    if (!fn) continue;
    targets.set(call, fn);
    if (!exact(call, fn)) boxed.add(fn);
  }
  for (const [call, fn] of targets) {
    const caller = calls.get(call);
    if (caller && !boxed.has(fn)) edges.get(fn)!.add(caller);
  }

  const omitted = new Set<Binding>();
  for (const [binding, fn] of known) if (!boxed.has(fn)) omitted.add(binding);
  // Lifted procedures receive their captures directly. A sibling caller
  // must relay those words even if it only used to capture the procedure.
  // Propagate along both call and lexical creation edges until stable.
  const free = new Map<Procedure, Set<Binding>>();
  const pending = new Set(core.procedures);
  for (const fn of core.procedures)
    free.set(fn, new Set([...fn.free].filter(x => !omitted.has(x))));
  for (const fn of pending) {
    pending.delete(fn);
    for (const parent of edges.get(fn)!) {
      const captures = free.get(parent)!;
      for (const x of free.get(fn)!) {
        if (x.owner === parent.id || captures.has(x)) continue;
        captures.add(x);
        pending.add(parent);
      }
    }
  }
  return { targets, boxed, free, omitted };
}
