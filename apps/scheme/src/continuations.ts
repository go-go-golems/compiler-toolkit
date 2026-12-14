import type { Binding, Core, Expr, Procedure } from './core.ts';

// Reify the return path only for programs which can capture it. A converted
// procedure takes the return closure before its ordinary operands. Generated
// return closures take one result word, including a multiple-value packet.
// Call planning handles these transfers after conversion.
export function continuations(core: Core): Core {
  if (!core.usedPrimitives.has('%capture')) return core;
  const procedures = core.procedures.slice();
  const bindings = core.bindings;
  function temp(at: string, name: string): Binding {
    const b = { id: bindings.length, owner: -1, name, at, cell: false };
    bindings.push(b);
    return b;
  }
  const get = (binding: Binding): Expr => ({ kind: 'get', at: binding.at, binding });
  const call = (at: string, operator: Expr, ...args: Expr[]): Expr => ({ kind: 'call', at, operator, args });
  const bind = (binding: Binding, value: Expr, body: Expr): Expr => ({
    kind: 'let', at: binding.at, recursive: false, inits: [{ binding, value }], body,
  });
  function closure(at: string, params: Binding[], body: Expr): Expr {
    const id = procedures.length;
    procedures.push({ id, at, name: 'resume', params, free: new Set(), body });
    return { kind: 'lambda', at, code: id };
  }
  // For each argument, materialize its value before evaluating the next.
  // This preserves reads of mutable cells across a call or continuation jump.
  type Finish = (x: Expr) => Expr;
  // A subtree containing only ordinary Mid operations cannot suspend.
  // Evaluate it directly, including nested primitive computations.
  function direct(e: Expr): boolean {
    switch (e.kind) {
      case 'call': return false;
      case 'primitive': return e.name !== '%capture' && e.args.every(direct);
      case 'if': return direct(e.test) && direct(e.yes) && direct(e.no);
      case 'let': return e.inits.every(i => direct(i.value)) && direct(e.body);
      case 'begin': return e.items.every(direct);
      case 'set': return direct(e.value);
      default: return true;
    }
  }
  function once(e: Expr, finish: Finish): Expr {
    const x = temp(e.at, 'result');
    const rest = finish(get(x));
    if (direct(e)) return bind(x, e, rest);
    return convert(e, closure(e.at, [x], rest));
  }
  function operands(es: Expr[], finish: (xs: Expr[]) => Expr, done: Expr[] = []): Expr {
    if (done.length === es.length) return finish(done);
    return once(es[done.length], v => operands(es, finish, [...done, v]));
  }
  function convert(e: Expr, k: Expr): Expr {
    const at = e.at;
    const send = (x: Expr) => call(at, k, x);
    if (direct(e)) return send(e);
    switch (e.kind) {
      case 'call': return operands([e.operator, ...e.args], ([operator, ...args]) =>
        ({ kind: 'call', operator, args: [k, ...args], spread: e.spread, at }));
      case 'primitive':
        if (e.name === '%capture') return once(e.args[0], receiver => {
          const result = temp(at, 'answer');
          const escape = closure(at, [temp(at, 'discard'), result], send(get(result)));
          return call(at, receiver, k, escape);
        });
        return operands(e.args, args => send({ ...e, args }));
      case 'set': return once(e.value, value => send({ ...e, value }));
      case 'if': return once(e.test, test => {
        const next = temp(at, 'join');
        return bind(next, k, { ...e, test, yes: convert(e.yes, get(next)), no: convert(e.no, get(next)) });
      });
      case 'begin': {
        let result = convert(e.items[e.items.length - 1], k);
        for (let i = e.items.length - 2; i >= 0; i--) result = once(e.items[i], () => result);
        return result;
      }
      case 'let': {
        let body = convert(e.body, k);
        for (let i = e.inits.length - 1; i >= 0; i--) {
          const { binding, value } = e.inits[i], rest = body;
          body = once(value, x => e.recursive
            ? { kind: 'begin', at, items: [{ kind: 'set', binding, value: x, at }, rest] }
            : bind(binding, x, rest));
        }
        if (!e.recursive) return body;
        return { ...e, body, inits: e.inits.map(({ binding }) =>
          ({ binding, value: { kind: 'literal', value: false, at } })) };
      }
      default: return send(e);
    }
  }
  for (const fn of core.procedures) {
    const k = temp(fn.at, 'return');
    fn.params.unshift(k);
    fn.body = convert(fn.body, get(k));
  }
  const answer = temp(core.main.at, 'answer');
  const main = convert(core.main, closure(core.main.at, [answer], get(answer)));
  captures(main, procedures);
  return { ...core, procedures, main };
}

// A split moves both references and definitions into the new procedures.
// Compute lexical ownership first, then relay free variables across each
// closure edge. A child can capture a parent binding without copying a cell.
function captures(main: Expr, procedures: Procedure[]) {
  // Recursive locations created at module entry live for the invocation.
  // Lowering gives them fixed slots, so a chain of pending returns need
  // not copy the whole reachable library into every return closure.
  const roots = new Set(main.kind === 'let' && main.recursive ? main.inits.map(init => init.binding) : []);
  // The depth of the return chain grows with the number of sequential calls.
  // Queue procedure bodies, then propagate captures from children to parents.
  const edges: { child: Procedure; parent?: Procedure }[] = [];
  function visit(e: Expr, fn?: Procedure) {
    const owner = fn?.id ?? -1;
    const use = (b: Binding) => { if (fn && b.owner !== owner && !roots.has(b)) fn.free.add(b); };
    switch (e.kind) {
      case 'lambda': {
        const child = procedures[e.code];
        child.free.clear();
        for (const b of child.params) b.owner = child.id;
        if (child.rest) child.rest.owner = child.id;
        edges.push({ child, parent: fn });
        break;
      }
      case 'get': use(e.binding); break;
      case 'set': use(e.binding); visit(e.value, fn); break;
      case 'let':
        for (const init of e.inits) init.binding.owner = owner;
        for (const init of e.inits) visit(init.value, fn);
        visit(e.body, fn);
        break;
      case 'begin': for (const item of e.items) visit(item, fn); break;
      case 'if': visit(e.test, fn); visit(e.yes, fn); visit(e.no, fn); break;
      case 'call': visit(e.operator, fn); for (const a of e.args) visit(a, fn); break;
      case 'primitive': for (const a of e.args) visit(a, fn); break;
    }
  }
  visit(main);
  for (const { child } of edges) visit(child.body, child);
  for (const { child, parent } of edges.reverse()) {
    if (parent) for (const b of child.free) if (b.owner !== parent.id) parent.free.add(b);
  }
}
