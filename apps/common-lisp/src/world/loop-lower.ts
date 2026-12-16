import type { Word } from './heap.ts';
import type { Syntax } from './syntax.ts';
import type { Action, Driver, LoopPlan, Pattern } from './loop-plan.ts';

/** A scope is built in source order, then wrapped around the inner
 * program. Only the generated source runs on an iteration back edge. */
type Scope = (inner: Word) => Word;

export function lowerLoop(s: Syntax, plan: LoopPlan) {
  const w = s.world, { nil, t, heap: h } = w;
  const top = s.fresh('NEXT'), end = s.fresh('FINISH');
  const done = s.call('GO', end);
  const one = h.integer(1n);
  const block = (value: Word) => s.call('BLOCK', plan.name, value);
  const leave = (value: Word) => s.call('RETURN-FROM', plan.name, value);
  const seq = (forms: Word[]) => forms.length === 1 ? forms[0] : s.call('PROGN', ...forms);
  const letForm = (bindings: Word[], body: Word, declarations: Word[] = []) => bindings.length
    ? s.call('LET', s.list(...bindings), ...declarations, body) : body;
  const set = (v: Word, x: Word) => s.call('SETQ', v, x);

  // Do not ask a type expander to run during inspection of the plan.
  // Defaults become constants in this particular expansion.
  function initial(type?: Word, numeric = false) {
    if (type !== undefined && type !== nil && type !== t) {
      const subtype = (name: string) => w.types.subtype(type, w.cl(name)) === 'yes';
      if (subtype('FLOAT')) return s.keep(h.float(0, subtype('DOUBLE-FLOAT') ? 'double' : 'single'));
      if (subtype('NUMBER')) return 0n;
    }
    return numeric ? 0n : nil;
  }

  const scopes: Scope[] = [], tests: Word[] = [], storage: Word[] = [];
  const first = s.fresh('FIRST'), backedge: Word[] = [];
  let needsFirst = false;
  function choose(firstValue: Word, laterValue: Word) {
    needsFirst = true;
    return s.call('IF', first, firstValue, laterValue);
  }

  // Only the first update can cross the jump back to the loop head.
  // Later updates must stay behind all earlier drivers' tests. Keeping
  // the first one on the edge eliminates a per-iteration flag for the
  // common single arithmetic or list driver.
  function advance(form: Word) {
    if (!tests.length && !backedge.length) backedge.push(form);
    else tests.push(choose(nil, form));
  }

  // Each group has three layers. Evaluate its operand forms in source
  // order, bind the user's names together, then enter the next group.
  // Temporary projections ensure each subtree of a pattern is read once.
  for (const group of plan.groups) {
    const inputs: Word[] = [], bindings: Word[] = [], declarations: Word[] = [], wrappers: Scope[] = [];
    function input(form: Word, prefix: string) {
      const v = s.fresh(prefix);
      inputs.push(s.list(v, form));
      return v;
    }
    function bind(name: Word, value: Word, type?: Word) {
      bindings.push(s.list(name, value));
      if (type !== undefined && type !== nil) declarations.push(s.call('DECLARE', s.call('TYPE', type, name)));
    }
    function introduce(p: Pattern, value?: Word) {
      if (p.kind === 'variable') bind(p.name, value ?? initial(p.type), p.type);
      if (p.kind === 'pair') {
        const x = value === undefined ? undefined : input(value, 'PATTERN');
        introduce(p.car, x === undefined ? undefined : s.call('CAR', x));
        introduce(p.cdr, x === undefined ? undefined : s.call('CDR', x));
      }
      if (p.kind === 'ignore' && value !== undefined) input(value, 'IGNORED');
    }

    // Driver groups joined by AND stage writes to fresh temporaries.
    // Their right-hand sides and iterator calls still run left to right.
    const parallel = group.kind === 'for' && group.drivers.length > 1;
    const publish: Word[] = [], after: Word[] = [];
    function step(name: Word, updated: Word) {
      if (parallel) {
        const next = s.fresh('PENDING');
        bindings.push(next);
        tests.push(set(next, choose(name, updated)));
        publish.push(name, next);
      } else advance(set(name, updated));
    }
    function nextTail(d: Extract<Driver, { kind: 'in' | 'on' }>, tail: Word) {
      return d.by === undefined ? s.call('CDR', tail) : s.call('FUNCALL', input(d.by, 'BY'), tail);
    }
    function assign(p: Pattern, value: Word): Word {
      if (p.kind === 'ignore') return s.call('PROGN', value);
      if (p.kind === 'variable') {
        if (!parallel) return set(p.name, value);
        const v = s.fresh('PENDING');
        bindings.push(v);
        publish.push(p.name, v);
        return set(v, value);
      }
      const v = s.fresh('PART'), writes: Word[] = [];
      if (p.car.kind !== 'ignore') writes.push(assign(p.car, s.call('CAR', v)));
      if (p.cdr.kind !== 'ignore') writes.push(assign(p.cdr, s.call('CDR', v)));
      return letForm([s.list(v, value)], seq(writes));
    }
    function driver(d: Driver) {
      const p = d.target;
      if (d.kind === 'range') {
        let start: Word | undefined, limit: Word | undefined, stepSize = one;
        for (const term of d.terms) {
          const v = input(term.form, term.role.toUpperCase());
          if (term.role === 'start') start = v;
          else if (term.role === 'limit') limit = v;
          else stepSize = v;
        }
        const type = p.kind === 'variable' ? p.type : undefined;
        const name = p.kind === 'variable' ? p.name : s.fresh('COUNTER');
        bind(name, start ?? initial(type, true), type);
        step(name, s.call(d.descending ? '-' : '+', name, stepSize));
        if (limit !== undefined) {
          const stop = d.descending ? d.exclusive ? '<=' : '<' : d.exclusive ? '>=' : '>';
          after.push(s.call('IF', s.call(stop, name, limit), done));
        }
        return;
      }
      // A simple ON binding *is* the cursor. It holds the source during
      // INITIALLY and its terminal atom in FINALLY. Destructured values
      // and IN/ACROSS elements are selected only from nonempty inputs.
      if (d.kind === 'on' && p.kind === 'variable') {
        bind(p.name, input(d.list, 'TAIL'), p.type);
        step(p.name, nextTail(d, p.name));
        after.push(s.call('IF', s.call('ATOM', p.name), done));
        return;
      }
      introduce(p);
      switch (d.kind) {
        case 'assign':
          tests.push(assign(p, d.then === undefined ? d.first : choose(d.first, d.then)));
          break;
        case 'in': case 'on': {
          const tail = input(d.list, 'TAIL');
          advance(set(tail, nextTail(d, tail)));
          tests.push(s.call('IF', s.call(d.kind === 'in' ? 'ENDP' : 'ATOM', tail), done),
            assign(p, d.kind === 'in' ? s.call('CAR', tail) : tail));
          break;
        }
        case 'across': {
          const vector = input(d.vector, 'VECTOR'), size = input(s.call('LENGTH', vector), 'SIZE'), i = input(0n, 'INDEX');
          tests.push(s.call('IF', s.call('>=', i, size), done), assign(p, s.call('AREF', vector, i)), set(i, s.call('1+', i)));
          break;
        }
        case 'hash': case 'package': {
          const iter = s.fresh('ITERATOR'), ok = s.fresh('PRESENT'), item = s.fresh('ITEM');
          const packet = [ok, item], writes: Word[] = [];
          if (d.kind === 'hash') {
            const value = s.fresh('VALUE');
            packet.push(value);
            const spec = s.list(iter, input(d.table, 'TABLE'));
            wrappers.push(inner => s.call('WITH-HASH-TABLE-ITERATOR', spec, inner));
            writes.push(assign(p, d.keys ? item : value));
            if (d.other) {
              introduce(d.other);
              writes.push(assign(d.other, d.keys ? value : item));
            }
          } else {
            const kinds = [w.keyword('EXTERNAL')];
            if (d.access !== 'external') kinds.push(w.keyword('INTERNAL'));
            if (d.access === 'all') kinds.push(w.keyword('INHERITED'));
            const pkg = input(d.source ?? w.cl('*PACKAGE*'), 'PACKAGE');
            const spec = s.list(iter, pkg, ...kinds);
            wrappers.push(inner => s.call('WITH-PACKAGE-ITERATOR', spec, inner));
            writes.push(assign(p, item));
          }
          tests.push(s.call('MULTIPLE-VALUE-BIND', s.list(...packet), s.list(iter),
            s.call('IF', ok, seq(writes), done)));
          break;
        }
      }
    }

    if (group.kind === 'with') {
      for (const b of group.bindings) introduce(b.target, b.init === undefined ? undefined : input(b.init, 'VALUE'));
    } else if (group.kind === 'repeat') {
      const n = input(group.count, 'REMAINING');
      tests.push(s.call('IF', s.call('<=', n, 0n), done), set(n, s.call('1-', n)));
    } else {
      group.drivers.forEach(driver);
      // Bounds inspect the newly published simultaneous state. Exhaustion
      // of a source that cannot supply an element branches before this.
      if (publish.length) tests.push(s.call('SETQ', ...publish));
      tests.push(...after);
    }
    scopes.push(body => {
      let scope = letForm(bindings, body, declarations);
      for (let i = wrappers.length - 1; i >= 0; i--) scope = wrappers[i](scope);
      return inputs.length ? s.call('LET*', s.list(...inputs), scope) : scope;
    });
  }

  const results = new Map<Word | undefined, { value: Word; tail?: Word }>();
  const types: Word[] = [];
  for (const [name, { family, type }] of plan.accumulators) {
    const value = name ?? s.fresh('RESULT'), tail = family === 'list' ? s.fresh('LAST') : undefined;
    storage.push(s.list(value, family === 'addition' ? initial(type, true) : nil));
    if (tail !== undefined) storage.push(tail);
    if (type !== undefined && type !== nil) types.push(s.call('DECLARE', s.call('TYPE', type, value)));
    results.set(name, { value, tail });
  }

  function action(a: Action, it?: Word): Word {
    if (a.kind === 'do') return seq(a.forms);
    if (a.kind === 'if') {
      const v = s.fresh('TEST');
      const branch = (xs: Action[]) => seq(xs.map(x => action(x, v)));
      return letForm([s.list(v, a.test)], s.call('IF', v, branch(a.unless ? a.no : a.yes), branch(a.unless ? a.yes : a.no)));
    }
    const x = a.value.it ? it! : a.value.form;
    if (a.kind === 'return') return leave(x);
    const { value, tail } = results.get(a.into)!;
    switch (a.op) {
      case 'SUM': return set(value, s.call('+', value, x));
      case 'COUNT': return s.call('IF', x, set(value, s.call('1+', value)));
      case 'MINIMIZE': case 'MAXIMIZE': {
        const v = s.fresh('TERM');
        return letForm([s.list(v, x)], set(value, s.call('IF', value, s.call(a.op === 'MINIMIZE' ? 'MIN' : 'MAX', value, v), v)));
      }
      case 'COLLECT': case 'APPEND': case 'NCONC': {
        const v = s.fresh('CHUNK');
        const contribution = a.op === 'COLLECT' ? s.call('LIST', x) : a.op === 'APPEND' ? s.call('COPY-LIST', x) : x;
        const link = seq([s.call('IF', tail!, s.call('RPLACD', tail!, v), set(value, v)),
          set(tail!, a.op === 'COLLECT' ? v : s.call('LAST', v))]);
        return letForm([s.list(v, contribution)], a.op === 'COLLECT' ? link : s.call('IF', v, link));
      }
    }
  }

  const actions = plan.body.map(a => {
    if (a.kind !== 'test') return action(a);
    switch (a.op) {
      case 'WHILE': return s.call('IF', a.form, nil, done);
      case 'UNTIL': return s.call('IF', a.form, done);
      case 'ALWAYS': return s.call('IF', a.form, nil, leave(nil));
      case 'NEVER': return s.call('IF', a.form, leave(nil));
      case 'THEREIS': {
        const v = s.fresh('WITNESS');
        return letForm([s.list(v, a.form)], s.call('IF', v, leave(v)));
      }
    }
  });
  if (needsFirst) { storage.push(s.list(first, t)); actions.push(set(first, nil)); }
  const body = s.call('TAGBODY', ...plan.initially, top, ...tests, ...actions, ...backedge, s.call('GO', top), end, ...plan.finally);
  if (plan.simple) return block(body);
  // A named block is the only early destination. LOOP-FINISH jumps to
  // normal finalization and is shadowed by a nested extended LOOP.
  const finish = s.list(w.cl('LOOP-FINISH'), nil, s.quote(done));
  const loop = s.call('MACROLET', s.list(finish), body);
  const implicit = results.get(undefined)?.value ?? (plan.defaultTrue ? t : nil);
  let inner = letForm(storage, seq([loop, implicit]), types);
  for (let i = scopes.length - 1; i >= 0; i--) inner = scopes[i](inner);
  return block(inner);
}
