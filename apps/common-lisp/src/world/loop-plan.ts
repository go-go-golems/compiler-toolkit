import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import type { Syntax } from './syntax.ts';

/** Half-open indices into the operands of one LOOP. All words retain their
 * original identity. The enclosing expansion scope owns their lifetime. */
type Span = { start: number; end: number };
export type Pattern =
  | { kind: 'ignore' }
  | { kind: 'variable'; name: Word; type?: Word }
  | { kind: 'pair'; car: Pattern; cdr: Pattern };
type Bound = { target: Pattern };
export type RangeTerm = { role: 'start' | 'limit' | 'step'; form: Word };
export type Driver = Bound & (
  | { kind: 'range'; descending: boolean; exclusive: boolean; terms: RangeTerm[] }
  | { kind: 'in' | 'on'; list: Word; by?: Word }
  | { kind: 'assign'; first: Word; then?: Word }
  | { kind: 'across'; vector: Word }
  | { kind: 'hash'; table: Word; keys: boolean; other?: Pattern }
  | { kind: 'package'; source?: Word; access: 'all' | 'present' | 'external' }
);
type Operation = 'COLLECT' | 'APPEND' | 'NCONC' | 'SUM' | 'COUNT' | 'MINIMIZE' | 'MAXIMIZE';
type Operand = { form: Word; it: boolean };
export type Action = Span & (
  | { kind: 'do'; forms: Word[] }
  | { kind: 'return'; value: Operand }
  | { kind: 'if'; test: Word; unless: boolean; yes: Action[]; no: Action[] }
  | { kind: 'accumulate'; op: Operation; value: Operand; into?: Word; type?: Word }
);
type Group = Span & (
  | { kind: 'with'; bindings: (Bound & { init?: Word })[] }
  | { kind: 'for'; drivers: Driver[] }
  | { kind: 'repeat'; count: Word }
);
type Test = Span & { kind: 'test'; op: 'ALWAYS' | 'NEVER' | 'THEREIS' | 'WHILE' | 'UNTIL'; form: Word };
export type LoopClause = Group | Test | Action | (Span & { kind: 'initially' | 'finally'; forms: Word[] });
export type LoopClauses = { name: Word; simple: boolean; clauses: LoopClause[] };
type Accumulator = { family: 'list' | 'addition' | 'extremum'; type?: Word };
export type LoopPlan = {
  name: Word; simple: boolean; groups: Group[]; initially: Word[]; body: (Test | Action)[];
  finally: Word[]; accumulators: Map<Word | undefined, Accumulator>; defaultTrue: boolean;
};

const operations = new Map<string, Operation>([
  ['COLLECT', 'COLLECT'], ['COLLECTING', 'COLLECT'], ['APPEND', 'APPEND'], ['APPENDING', 'APPEND'],
  ['NCONC', 'NCONC'], ['NCONCING', 'NCONC'], ['SUM', 'SUM'], ['SUMMING', 'SUM'],
  ['COUNT', 'COUNT'], ['COUNTING', 'COUNT'], ['MINIMIZE', 'MINIMIZE'], ['MINIMIZING', 'MINIMIZE'],
  ['MAXIMIZE', 'MAXIMIZE'], ['MAXIMIZING', 'MAXIMIZE'],
]);
function family(op: Operation) {
  if (op === 'COLLECT' || op === 'APPEND' || op === 'NCONC') return 'list';
  return op === 'SUM' || op === 'COUNT' ? 'addition' : 'extremum';
}

function invalid(start: number, message: string): never {
  return fault('LOOP operand ' + start + ': ' + message);
}

export function parseLoop(s: Syntax, words: readonly Word[]): LoopClauses {
  const w = s.world, { nil, heap: h } = w;
  if (words.every(x => h.kind(x) === 'pair'))
    return { name: nil, simple: true, clauses: [{ kind: 'do', start: 0, end: words.length, forms: [...words] }] };

  let i = 0;
  // Grammar positions alone accept names from arbitrary packages.
  function keyword(x = words[i]) { return x !== undefined && h.kind(x) === 'symbol' ? w.symbol(x).name : ''; }
  function match(...names: string[]) {
    const key = keyword();
    if (!names.includes(key)) return false;
    i++;
    return true;
  }
  function take(what: string) { return words[i] === undefined ? invalid(i, 'missing ' + what) : words[i++]; }
  function name(what: string) {
    const x = take(what);
    return h.kind(x) === 'symbol' ? x : invalid(i - 1, 'expected ' + what + ' symbol');
  }
  function forms(key: string) {
    const begin = i;
    while (i < words.length && h.kind(words[i]) === 'pair') i++;
    if (begin === i) invalid(i, 'expected compound form after ' + key);
    return words.slice(begin, i);
  }
  function annotation() {
    if (match('OF-TYPE')) return take('type after OF-TYPE');
    if (match('FIXNUM', 'FLOAT', 'T', 'NIL')) return w.cl(keyword(words[i - 1]));
    return undefined;
  }

  // Match types against the binding tree first. A cons type at a variable
  // leaf is a compound specifier. An atomic type distributes over a subtree.
  function pattern(x: Word, type?: Word): Pattern {
    if (x === nil) return { kind: 'ignore' };
    if (h.kind(x) === 'symbol') return { kind: 'variable', name: x, type };
    if (h.kind(x) !== 'pair') invalid(i - 1, 'expected binding pattern');
    const part = (n: number) => pattern(h.get(x, n), type !== undefined && h.kind(type) === 'pair' ? h.get(type, n) : type);
    return { kind: 'pair', car: part(0), cdr: part(1) };
  }
  function binding() { return pattern(take('variable'), annotation()); }

  function range(target: Pattern, start: number): Driver {
    const terms: RangeTerm[] = [];
    let up = false, down = false, exclusive = false, from = false;
    for (;;) {
      const k = keyword();
      let role: RangeTerm['role'];
      if (match('FROM', 'UPFROM', 'DOWNFROM')) {
        role = 'start';
        from = true;
      } else if (match('BELOW', 'TO', 'UPTO', 'DOWNTO', 'ABOVE')) {
        role = 'limit';
        exclusive = k === 'BELOW' || k === 'ABOVE';
      } else if (match('BY')) role = 'step';
      else break;
      if (terms.some(t => t.role === role)) invalid(i - 1, 'repeated arithmetic ' + k);
      up ||= k === 'UPFROM' || k === 'BELOW' || k === 'UPTO';
      down ||= k === 'DOWNFROM' || k === 'ABOVE' || k === 'DOWNTO';
      terms.push({ role, form: take('expression after ' + k) });
    }
    if (!terms.length) invalid(i, 'expected FOR driver, found ' + keyword());
    if (up && down) invalid(start, 'inconsistent FOR arithmetic direction');
    if (down && !from) invalid(start, 'descending FOR requires a starting value');
    return { kind: 'range', target, terms, descending: down, exclusive };
  }

  function driver(): Driver {
    const start = i, target = binding(), k = keyword();
    if (match('IN', 'ON')) return { kind: k === 'IN' ? 'in' : 'on', target,
      list: take('list after ' + k), by: match('BY') ? take('BY function') : undefined };
    if (match('=')) return { kind: 'assign', target, first: take('initial form'),
      then: match('THEN') ? take('THEN form') : undefined };
    if (match('ACROSS')) return { kind: 'across', target, vector: take('vector after ACROSS') };
    if (!match('BEING')) return range(target, start);
    if (!match('EACH', 'THE')) invalid(i, 'expected EACH or THE after BEING');
    const source = keyword();
    if (match('HASH-KEY', 'HASH-KEYS', 'HASH-VALUE', 'HASH-VALUES')) {
      if (!match('IN', 'OF')) invalid(i, 'expected IN or OF after ' + source);
      const keys = source.startsWith('HASH-KEY'), table = take('hash table');
      let other: Pattern | undefined;
      if (match('USING')) {
        const spec = s.items(take('USING binding')), role = keys ? 'HASH-VALUE' : 'HASH-KEY';
        if (spec.length !== 2 || keyword(spec[0]) !== role) invalid(i - 1, 'expected USING (' + role + ' variable)');
        other = pattern(spec[1]);
      }
      return { kind: 'hash', target, table, keys, other };
    }
    if (!match('SYMBOL', 'SYMBOLS', 'PRESENT-SYMBOL', 'PRESENT-SYMBOLS', 'EXTERNAL-SYMBOL', 'EXTERNAL-SYMBOLS'))
      invalid(i, 'unknown BEING source ' + source);
    return { kind: 'package', target, source: match('IN', 'OF') ? take('package') : undefined,
      access: source.startsWith('PRESENT') ? 'present' : source.startsWith('EXTERNAL') ? 'external' : 'all' };
  }

  // Like SBCL, reserve IT for the first selectable clause directly
  // following a test. AND and ELSE start ordinary lexical operands.
  function branch(afterTest: boolean): Action[] {
    const actions = [action(afterTest)];
    while (match('AND')) actions.push(action(false));
    return actions;
  }
  function action(allowIt: boolean): Action {
    const start = i, k = keyword();
    if (match('DO', 'DOING')) return { kind: 'do', start, forms: forms(k), end: i };
    if (match('IF', 'WHEN', 'UNLESS')) {
      const test = take('test after ' + k), yes = branch(true), no = match('ELSE') ? branch(false) : [];
      match('END');
      return { kind: 'if', start, end: i, test, unless: k === 'UNLESS', yes, no };
    }
    const operand = (): Operand => ({ it: allowIt && keyword() === 'IT', form: take('value after ' + k) });
    if (match('RETURN')) return { kind: 'return', start, value: operand(), end: i };
    const op = operations.get(k) ?? invalid(i, 'unexpected clause ' + (k || 'form'));
    i++;
    const value = operand(), into = match('INTO') ? name('INTO') : undefined;
    const type = family(op) === 'list' ? undefined : annotation();
    return { kind: 'accumulate', start, op, value, into, type, end: i };
  }

  function clause(): LoopClause {
    const start = i, k = keyword();
    if (match('WITH')) {
      const bindings = [];
      do bindings.push({ target: binding(), init: match('=') ? take('WITH initializer') : undefined });
      while (match('AND'));
      return { kind: 'with', start, end: i, bindings };
    }
    if (match('FOR', 'AS')) {
      const drivers = [driver()];
      while (match('AND')) drivers.push(driver());
      return { kind: 'for', start, end: i, drivers };
    }
    if (match('REPEAT')) return { kind: 'repeat', start, count: take('REPEAT count'), end: i };
    if (match('INITIALLY', 'FINALLY'))
      return { kind: k === 'INITIALLY' ? 'initially' : 'finally', start, forms: forms(k), end: i };
    if (k === 'WHILE' || k === 'UNTIL' || k === 'ALWAYS' || k === 'NEVER' || k === 'THEREIS') {
      i++;
      return { kind: 'test', start, op: k, form: take('test after ' + k), end: i };
    }
    return action(false);
  }

  const block = match('NAMED') ? name('NAMED') : nil;
  const clauses: LoopClause[] = [];
  while (i < words.length) clauses.push(clause());
  return { name: block, simple: false, clauses };
}

export function planLoop(s: Syntax, parsed: LoopClauses): LoopPlan {
  const w = s.world;
  const plan: LoopPlan = { name: parsed.name, simple: parsed.simple, groups: [], initially: [], body: [],
    finally: [], accumulators: new Map(), defaultTrue: false };
  const variables = new Set<Word>();
  let predicate: Test | undefined;
  function bind(x: Word, start: number) {
    const symbol = w.symbol(x);
    if (symbol.value.constant) invalid(start, 'constant LOOP variable ' + symbol.name);
    if (variables.has(x)) invalid(start, 'duplicate LOOP variable ' + symbol.name);
    variables.add(x);
  }
  function register(p: Pattern, start: number) {
    if (p.kind === 'pair') { register(p.car, start); register(p.cdr, start); }
    if (p.kind === 'variable') bind(p.name, start);
  }
  function check(action: Action) {
    if (action.kind === 'if') { action.yes.forEach(check); action.no.forEach(check); }
    if (action.kind !== 'accumulate') return;
    const { into, start, op, type } = action;
    const previous = plan.accumulators.get(into);
    if (!previous && into !== undefined) bind(into, start);
    if (previous && previous.family !== family(op)) invalid(start, 'incompatible accumulation with ' + op);
    plan.accumulators.set(into, { family: family(op), type: previous?.type ?? type });
  }
  for (const c of parsed.clauses) {
    switch (c.kind) {
      case 'initially': plan.initially.push(...c.forms); break;
      case 'finally': plan.finally.push(...c.forms); break;
      case 'with': case 'for': case 'repeat':
        if (plan.body.length) invalid(c.start, 'late ' + c.kind.toUpperCase() + ' clause');
        if (c.kind === 'with') for (const b of c.bindings) register(b.target, c.start);
        if (c.kind === 'for') for (const d of c.drivers) {
          register(d.target, c.start);
          if (d.kind === 'hash' && d.other) register(d.other, c.start);
        }
        plan.groups.push(c);
        break;
      case 'test':
        if (c.op === 'ALWAYS' || c.op === 'NEVER' || c.op === 'THEREIS') {
          predicate = c;
          if (c.op !== 'THEREIS') plan.defaultTrue = true;
        }
        plan.body.push(c);
        break;
      default: check(c); plan.body.push(c);
    }
  }
  if (predicate && plan.accumulators.has(undefined))
    invalid(predicate.start, predicate.op + ' conflicts with implicit accumulation');
  return plan;
}
