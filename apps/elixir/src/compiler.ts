import { tk } from '@go-go-golems/compiler-toolkit';
import type { BlockOf, BuilderOfIR, ValueOf } from '@go-go-golems/compiler-toolkit';
import { printFunction } from '@go-go-golems/ctk-workbench/trace';
import type { IRSnapshot } from '@go-go-golems/ctk-workbench';
import type { Definition, Expr, Row, Source } from './ast.ts';
import { freeNames } from './captures.ts';
import { Ex } from './ir.ts';
import type { Term } from './terms.ts';

type Block = BlockOf<typeof Ex>;
type V = ValueOf<typeof Ex>;
type Env = Map<string, V>;
type Check = (test: V, reason: string) => void;

const key = (name: string, arity: number) => `${name}/${arity}`;

/** The actual decision graph and Ex share block names, edges, locations and value references. */
export function compile(source: Source) {
  const module = Ex.module();
  const functions = new Map<string, Definition[]>();
  const exported = new Set<string>();
  const lifted = new Map<string, { rows: Row[]; names: string[] }>();
  const decisions = new Map<string, string>();
  for (const row of source.clauses) {
    const id = key(row.name, row.patterns.length);
    if (!functions.has(id)) functions.set(id, []);
    functions.get(id)!.push(row);
  }
  for (const [id, rows] of functions) {
    if (rows[0].visibility === 'def') exported.add(id);
    const args = rows[0].patterns.map((_, i) => 'a' + i);
    module.fn(id, args, (b, ...values) => lower(b, values, id, rows, source, functions, decisions, lifted, []));
  }
  // Lowering one function may discover another nested lambda. Map iteration
  // visits each new entry once, after the creating function has been built.
  for (const [id, { rows, names }] of lifted) {
    const params = names.concat(rows[0].patterns.map((_, i) => 'arg' + i));
    module.fn(id, params.map((_, i) => 'a' + i), (b, ...values) =>
      lower(b, values, id, rows, source, functions, decisions, lifted, names));
  }
  module.apply(tk.std.verifySSA);
  const call = (id: string, args: Term[]): Term => module.run(id, args, { call });

  function snapshots(id: string): { decisions: IRSnapshot; ex: IRSnapshot } {
    const ex = printFunction(module.fn(id), 'ex');
    const lines: IRSnapshot['lines'] = [];
    const blocks = ex.blocks.map((block, i) => {
      const line = lines.length;
      lines.push({ text: block.name + ':', block: i });
      const term = module.fn(id).blocks[i].terminator!;
      const text = decisions.get(id + ':' + block.name) ?? String(term);
      lines.push({ text, ref: term.ref, loc: term.loc?.where, block: i });
      return { ...block, line };
    });
    return { decisions: { fn: id, ir: 'decisions', lines, blocks }, ex };
  }

  function run(name: string, ...args: Term[]): Term {
    const id = key(name, args.length);
    if (!exported.has(id)) throw Error(`undefined function ${source.name}.${id}`);
    return call(id, args);
  }
  return { module, snapshots, run, lifted, exported };
}

function lower(b: BuilderOfIR<typeof Ex>, args: V[], id: string, rows: Row[], source: Source,
               functions: Map<string, Definition[]>, decisions: Map<string, string>,
               lifted: Map<string, { rows: Row[]; names: string[] }>, captures: string[]) {
  const loc = (e: { at: string }) => b.loc(source.file + ':' + e.at);
  const unsupported = (e: Expr, what: string): never => {
    const name = 'name' in e ? e.name : e.kind;
    throw Error(`${source.file}:${e.at} unsupported ${what} ${name}`);
  };
  const header = b.block('match');
  loc(rows[0]);
  const params = b.params(header, args.length);
  b.jump(header.to(...args)).at(header);

  // Make failure blocks only for refutable rows. Checks in a row share their
  // failure destination, and projections are dominated by their shape test.
  function checks() {
    let failure: Block | undefined;
    const check: Check = (test, reason) => {
      const pass = b.block();
      failure ??= b.block();
      decisions.set(id + ':' + b.current.name, `${reason} ? ${pass.name} : ${failure.name}`);
      b.br(test, pass.to(), failure.to()).at(pass);
    };
    return { check, failure: () => failure };
  }

  function pattern(p: Expr, value: V, bindings: Env, check: Check) {
    loc(p);
    switch (p.kind) {
      case 'var': {
        if (p.name === '_') return;
        const previous = bindings.get(p.name);
        if (previous) check(b.equal(value, previous), `${value.ref} equals ${p.name}`);
        else bindings.set(p.name, value);
        return;
      }
      case 'atom': case 'integer': case 'empty':
        check(b.equal(value, expr(p, bindings)), `${value.ref} matches ${p.kind === 'atom' ? ':' + p.name : p.kind === 'integer' ? p.digits : '[]'}`);
        return;
      case 'cons':
        check(b.is_cons(value), `${value.ref} is cons`);
        pattern(p.head, b.head(value), bindings, check);
        loc(p);
        pattern(p.tail, b.tail(value), bindings, check);
        return;
      case 'tuple':
        check(b.is_tuple(value, p.items.length), `${value.ref} is tuple/${p.items.length}`);
        p.items.forEach((item, i) => {
          loc(p);
          pattern(item, b.item(value, i), bindings, check);
        });
        return;
      default: unsupported(p, 'pattern');
    }
  }

  function guard(e: Expr, env: Env, check: Check) {
    if (e.kind === 'call' && e.name === 'and' && e.args.length === 2) {
      guard(e.args[0], env, check);
      guard(e.args[1], env, check);
    } else {
      const value = expr(e, env, true);
      loc(e);
      check(b.equal(value, b.atom('true')), 'guard ' + (e.kind === 'call' ? e.name : value.ref));
    }
  }

  // Evaluate left to right, but only publish sibling bindings after the group.
  // Record writes explicitly: x = x may supersede an earlier sibling's x = 2.
  function siblings(items: Expr[], env: Env, inGuard = false, writes?: Env): V[] {
    const pending: Env = new Map();
    const values = items.map(item => expr(item, new Map(env), inGuard, pending));
    pending.forEach((v, k) => {
      env.set(k, v);
      writes?.set(k, v);
    });
    return values;
  }

  function expr(e: Expr, env: Env, inGuard = false, writes?: Env): V {
    const child = (item: Expr) => expr(item, env, inGuard, writes);
    loc(e);
    switch (e.kind) {
      case 'integer': return b.integer(e.digits);
      case 'atom': return b.atom(e.name);
      case 'empty': return b.empty();
      case 'var': {
        const value = env.get(e.name);
        if (value) return value;
        throw Error(`${source.file}:${e.at} unbound variable ${e.name}`);
      }
      case 'tuple': {
        const items = siblings(e.items, env, inGuard, writes);
        loc(e);
        return b.tuple(...items);
      }
      case 'cons': {
        const [h, t] = siblings([e.head, e.tail], env, inGuard, writes);
        loc(e);
        return b.cons(h, t);
      }
      case 'fn': {
        if (inGuard) return unsupported(e, 'guard');
        const arity = e.clauses[0].patterns.length;
        if (e.clauses.some(row => row.patterns.length !== arity))
          throw Error(`${source.file}:${e.at} clauses of an anonymous function must have the same arity`);
        const callee = `$lambda${lifted.size}/${arity}`;
        const names = freeNames(e.clauses).filter(name => env.has(name));
        lifted.set(callee, { rows: e.clauses, names });
        return b.closure(...names.map(name => env.get(name)!), { callee, arity });
      }
      case 'apply': {
        if (inGuard) return unsupported(e, 'guard');
        const [callee, ...actuals] = siblings([e.callee, ...e.args], env, inGuard, writes);
        loc(e);
        return b.apply(callee, ...actuals);
      }
      case 'case': {
        if (inGuard) return unsupported(e, 'guard');
        const value = child(e.value);
        const join = b.block();
        const [result] = b.params(join, 1);
        match(e.clauses, [value], env, e, join);
        b.at(join);
        return result;
      }
      case 'call': {
        const target = key(e.name, e.args.length);
        if (!inGuard && target === '=/2') {
          const value = child(e.args[1]);
          const row = checks(), bindings: Env = new Map();
          pattern(e.args[0], value, bindings, row.check);
          const failure = row.failure();
          if (failure) {
            const success = b.current;
            b.at(failure);
            loc(e);
            b.ret(b.fail({ category: 'MatchError', message: 'no match of right hand side value' })).at(success);
          }
          bindings.forEach((v, k) => {
            env.set(k, v);
            writes?.set(k, v);
          });
          return value;
        }
        const xs = siblings(e.args, env, inGuard, writes);
        loc(e);
        switch (target) {
          case 'is_integer/1': return b.boolean_atom(b.is_integer(xs[0]));
          case 'is_atom/1': return b.boolean_atom(b.is_atom(xs[0]));
          case '===/2': return b.boolean_atom(b.equal(xs[0], xs[1]));
        }
        if (inGuard) return unsupported(e, 'guard');
        if (target === '+/2') return b.add(xs[0], xs[1]);
        if (target === '-/2') return b.sub(xs[0], xs[1]);
        if (!functions.has(target)) return unsupported(e, 'call');
        return b.call(...xs, { callee: target });
      }
    }
  }

  function body(forms: Expr[], env: Env, join?: Block) {
    for (const form of forms.slice(0, -1)) expr(form, env);
    const last = forms[forms.length - 1];
    if (!join && last.kind === 'call' && key(last.name, last.args.length) === id) {
      const values = siblings(last.args, env);
      loc(last);
      b.jump(header.to(...values));
    } else if (last.kind === 'case') {
      match(last.clauses, [expr(last.value, env)], env, last, join);
    } else {
      const result = expr(last, env);
      loc(last);
      if (join) b.jump(join.to(result));
      else b.ret(result);
    }
  }

  function match(clauses: Row[], values: V[], outer: Env, subject?: Expr, join?: Block) {
    for (const clause of clauses) {
      const row = checks(), bindings: Env = new Map();
      clause.patterns.forEach((p, i) => pattern(p, values[i], bindings, row.check));
      const env = new Map([...outer, ...bindings]);
      if (clause.guard) guard(clause.guard, env, row.check);
      body(clause.body, env, join);
      const next = row.failure();
      if (!next) return;
      b.at(next);
    }
    loc(subject ?? clauses[0]);
    b.ret(b.fail(subject
      ? { category: 'CaseClauseError', message: 'no case clause matching' }
      : { category: 'FunctionClauseError', message: `no function clause matching in ${source.name}.${id}` }));
  }

  match(rows, params.slice(captures.length), new Map(captures.map((name, i) => [name, params[i]])));
}
