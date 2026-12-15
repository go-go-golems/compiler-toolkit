import { isString } from './array-text.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import type { Machine } from './machine.ts';
import { checked } from './primitives.ts';
import { unpack } from './list.ts';
import { functionName } from './syntax.ts';
import type { Syntax } from './syntax.ts';
import type { World } from './world.ts';

type Slot = {
  name: Word;
  keys: Word[];
  init?: Word;
  type?: Word;
  doc?: Word;
  shared?: { value?: Word };
};
type Access = { write: boolean; slot: Word };
type Definition = {
  slots: Map<Word, Slot>;
  defaults: Map<Word, Word>;
  access: Map<Word, Access>;
  report?: Word;
  doc?: Word;
};
const definition = (): Definition => ({ slots: new Map(), defaults: new Map(), access: new Map() });

function fields(lineage: Definition[]) {
  const slots = new Map<Word, Slot[]>();
  for (const d of lineage) {
    for (const slot of d.slots.values()) {
      const declarations = slots.get(slot.name) ?? [];
      declarations.push(slot);
      slots.set(slot.name, declarations);
    }
  }
  return slots;
}

const standardSlots: [string, string[]][] = [
  ['SIMPLE-CONDITION', ['FORMAT-CONTROL', 'FORMAT-ARGUMENTS']],
  ['TYPE-ERROR', ['DATUM', 'EXPECTED-TYPE']],
  ['CELL-ERROR', ['NAME']],
  ['UNBOUND-SLOT', ['INSTANCE']],
  ['ARITHMETIC-ERROR', ['OPERATION', 'OPERANDS']],
  ['FILE-ERROR', ['PATHNAME']],
  ['STREAM-ERROR', ['STREAM']],
  ['PACKAGE-ERROR', ['PACKAGE']],
  ['PRINT-NOT-READABLE', ['OBJECT']],
];

/** Compile only executable subforms. Names, slot types and initialization
 * keys are literal syntax. The same constructor runs in the target session. */
function expand(s: Syntax, args: Word[]): Word {
  if (args.length < 3) fault('DEFINE-CONDITION requires a name, parents and slots');
  const [name, parents, slots, ...options] = args;
  const w = s.world;
  const thunk = (value: Word) => s.call('FUNCTION', s.call('LAMBDA', w.nil, value));
  const eachPair = (words: Word[], emit: (key: Word, value: Word) => Word) => {
    if (words.length % 2) fault('expected condition option pairs');
    const entries: Word[] = [];
    for (let i = 0; i < words.length; i += 2) entries.push(s.quote(words[i]), emit(words[i], words[i + 1]));
    return entries;
  };
  const fields = s.items(slots).map(item => {
    const [slot, ...rest] = w.heap.kind(item) === 'symbol' ? [item] : s.items(item);
    if (slot === undefined) fault('missing condition slot name');
    return s.call('LIST', s.quote(slot), ...eachPair(rest, (k, v) => k === w.keyword('INITFORM') ? thunk(v) : s.quote(v)));
  });
  const settings = options.map(option => {
    const [key, ...values] = s.items(option);
    if (key === w.keyword('DEFAULT-INITARGS'))
      return s.call('LIST', s.quote(key), ...eachPair(values, (_, value) => thunk(value)));
    if (values.length !== 1) fault('expected one condition option value');
    const value = values[0];
    return s.call('LIST', s.quote(key), key === w.keyword('REPORT') && !isString(w.heap, value)
      ? s.call('FUNCTION', value) : s.quote(value));
  });
  const install = s.internal('INSTALL-CONDITION', s.quote(name), s.quote(parents), s.call('LIST', ...fields), ...settings);
  return s.call('EVAL-WHEN', s.list(w.keyword('COMPILE-TOPLEVEL'), w.keyword('LOAD-TOPLEVEL'), w.keyword('EXECUTE')), install);
}

/** Condition records store [type, slot-name, value, ...]. Class slots live
 * with the defining class, so inheriting instances share the same storage. */
export class ConditionClasses {
  private readonly world: World;
  private readonly machine: Machine;
  private readonly definitions = new Map<Word, Definition>();
  private readonly installed = new Map<Word, boolean>();
  private readonly release: () => void;
  private readonly unbound: Word;

  constructor(world: World, machine: Machine, macros: MacroRuntime) {
    this.world = world;
    this.machine = machine;
    this.unbound = world.uninterned('UNBOUND-SLOT');
    this.release = world.heap.roots(() => this.roots());
    const { types, nil, t } = world;
    for (const [name, fields] of standardSlots) {
      const d = definition();
      for (const field of fields) {
        const slot = world.keyword(field);
        d.slots.set(slot, { name: slot, keys: [slot] });
        d.access.set(world.cl(name + '-' + field), { write: false, slot });
      }
      if (name === 'SIMPLE-CONDITION')
        d.defaults.set(world.keyword('FORMAT-ARGUMENTS'), machine.procedure(() => [nil]));
      this.register(world.cl(name), d);
    }
    machine.define('MAKE-CONDITION', [1], ([name, ...args]) => [this.make(name, args)]);
    machine.define('CTK:INSTALL-CONDITION', [3], args => [this.install(args)]);
    const slots = (condition: Word) => {
      if (!types.matches(condition, world.cl('CONDITION')))
        typeFault(world, condition, 'CONDITION', 'expected a condition for slot access');
      return this.lineage(types.of(condition));
    };
    machine.define('SLOT-EXISTS-P', 2, ([c, key]) => [slots(c).some(d => d.slots.has(key)) ? t : nil]);
    machine.define('SLOT-VALUE', 2, ([c, key]) => [this.bound(c, key, slots(c))]);
    machine.define('SLOT-BOUNDP', 2, ([c, key]) => {
      const defs = slots(c);
      if (!defs.some(d => d.slots.has(key))) fault('missing condition slot');
      return [this.read(c, key, defs) === undefined ? nil : t];
    });
    machine.define('SLOT-MAKUNBOUND', 2, ([c, key]) => [this.write(c, key, undefined, slots(c))]);
    machine.install(world.setter(world.cl('SLOT-VALUE')), checked('(SETF SLOT-VALUE)', 3,
      ([value, c, key]) => [this.write(c, key, value, slots(c))]));
    macros.macro('DEFINE-CONDITION', expand);
  }

  close(): void {
    this.release();
    this.definitions.clear();
  }

  private *roots() {
    yield this.unbound;
    for (const [name, d] of this.definitions) {
      yield name;
      yield* d.access.keys();
      yield* d.defaults.keys();
      if (d.report !== undefined) yield d.report;
      if (d.doc !== undefined) yield d.doc;
      yield* d.defaults.values();
      for (const slot of d.slots.values()) {
        yield slot.name;
        yield* slot.keys;
        if (slot.init !== undefined) yield slot.init;
        if (slot.type !== undefined) yield slot.type;
        if (slot.doc !== undefined) yield slot.doc;
        if (slot.shared?.value !== undefined) yield slot.shared.value;
      }
    }
  }

  private register(name: Word, d: Definition) {
    this.definitions.set(name, d);
    for (const [fn, { write }] of d.access) {
      if (this.installed.has(fn)) {
        if (this.installed.get(fn) !== write) fault('conflicting condition accessor arity');
        continue;
      }
      this.installed.set(fn, write);
      const label = this.world.symbol(fn).name;
      this.machine.install(fn, checked(label, write ? 2 : 1, args => {
        const condition = args[write ? 1 : 0];
        const lineage = this.lineage(this.world.types.of(condition));
        for (const owner of lineage) {
          const access = owner.access.get(fn);
          if (!access) continue;
          if (write) return [this.write(condition, access.slot, args[0], lineage)];
          return [this.bound(condition, access.slot, lineage)];
        }
        typeFault(this.world, condition, 'CONDITION', 'no applicable condition accessor ' + label);
      }));
    }
  }

  private lineage(name: Word, parents?: Word[]) {
    const result: Definition[] = [];
    for (const type of this.world.types.precedence(name, parents)) {
      if (parents && type === name) continue; // exclude the definition being replaced
      const d = this.definitions.get(type);
      if (d) result.push(d);
    }
    return result;
  }

  private install([name, bases, specs, ...options]: Word[]): Word {
    const w = this.world, h = w.heap;
    const symbol = (x: Word) => {
      if (h.kind(x) !== 'symbol') typeFault(w, x, 'SYMBOL', 'expected condition symbol');
      return x;
    };
    const keyword = (x: Word) => {
      const s = w.symbol(symbol(x));
      if (s.home !== w.package('KEYWORD')) fault('expected a condition option keyword');
      return s.name;
    };
    symbol(name);
    const parents = unpack(w, bases);
    const root = w.cl('CONDITION');
    if (!parents.length) parents.push(root);
    for (const base of parents)
      if (!w.types.derives(symbol(base), root)) fault('unknown condition parent');
    const d = definition();
    for (const spec of unpack(w, specs)) {
      const [key, ...pairs] = unpack(w, spec);
      if (d.slots.has(symbol(key))) fault('duplicate condition slot');
      const slot: Slot = { name: key, keys: [] };
      d.slots.set(key, slot);
      const seen = new Set<string>();
      for (let i = 0; i < pairs.length; i += 2) {
        const op = keyword(pairs[i]), x = pairs[i + 1];
        if (seen.has(op)) fault('duplicate condition slot option ' + op);
        switch (op) {
          case 'INITARG': slot.keys.push(symbol(x)); continue;
          case 'READER': case 'ACCESSOR':
            if (symbol(x) === w.nil) fault('missing condition reader name');
            d.access.set(x, { write: false, slot: key });
            if (op === 'ACCESSOR') d.access.set(w.setter(x), { write: true, slot: key });
            continue;
          case 'WRITER': d.access.set(functionName(w, x), { write: true, slot: key }); continue;
          case 'ALLOCATION':
            if (x === w.keyword('CLASS')) slot.shared = {};
            else if (x !== w.keyword('INSTANCE')) fault('unknown condition slot allocation');
            break;
          case 'INITFORM': slot.init = x; break;
          case 'TYPE': slot.type = x; break;
          case 'DOCUMENTATION': slot.doc = x; break;
          default: fault('unknown condition slot option ' + op);
        }
        seen.add(op);
      }
    }
    const seen = new Set<string>();
    for (const option of options) {
      const [key, ...values] = unpack(w, option);
      const op = keyword(key);
      if (seen.has(op)) fault('duplicate condition option ' + op);
      seen.add(op);
      if (op === 'REPORT') d.report = values[0];
      else if (op === 'DOCUMENTATION') d.doc = values[0];
      else if (op === 'DEFAULT-INITARGS') {
        for (let i = 0; i < values.length; i += 2) {
          const arg = symbol(values[i]);
          if (d.defaults.has(arg)) fault('duplicate condition default');
          d.defaults.set(arg, values[i + 1]);
        }
      } else fault('unknown condition option ' + op);
    }
    return h.scope(keep => {
      // A redeclared shared slot has fresh storage but can inherit its
      // initializer. Evaluate once, in the definition's dynamic environment.
      const effective = fields([d, ...this.lineage(name, parents)]);
      for (const slot of d.slots.values()) {
        if (!slot.shared) continue;
        const declarations = effective.get(slot.name)!;
        const init = declarations.find(decl => decl.init !== undefined)?.init;
        if (init === undefined) continue;
        const value = keep(this.machine.call(init, [])[0] ?? w.nil);
        for (const decl of declarations) this.check(decl, value);
        slot.shared.value = value;
      }
      w.types.define(name, parents);
      w.types.ensureClass(name, w.cl('STANDARD-CLASS'));
      this.register(name, d);
      return name;
    });
  }

  /** Look up a slot by symbol even for an inherited accessor. Redefining a
   * slot in the child keeps its inherited readers, keys and missing initform. */
  private read(condition: Word, key: Word, lineage: Definition[]): Word | undefined {
    const h = this.world.heap;
    for (const d of lineage) {
      const slot = d.slots.get(key);
      if (!slot) continue;
      if (slot.shared) return slot.shared.value;
      break;
    }
    for (let i = 1; i < h.length(condition); i += 2) {
      if (h.get(condition, i) !== key) continue;
      const value = h.get(condition, i + 1);
      return value === this.unbound ? undefined : value;
    }
  }

  private check(slot: Slot, value: Word) {
    if (slot.type !== undefined && !this.world.types.matches(value, slot.type))
      typeFault(this.world, value, slot.type, 'invalid condition slot value');
  }

  private bound(condition: Word, key: Word, lineage: Definition[]): Word {
    if (!lineage.some(d => d.slots.has(key))) fault('missing condition slot');
    const value = this.read(condition, key, lineage);
    if (value === undefined)
      fault('unbound condition slot', 'UNBOUND-SLOT', { NAME: key, INSTANCE: condition });
    return value;
  }

  private write(condition: Word, key: Word, value: Word | undefined, lineage: Definition[]): Word {
    const h = this.world.heap;
    let actual: Slot | undefined;
    for (const d of lineage) {
      const slot = d.slots.get(key);
      if (slot) {
        actual ??= slot;
        if (value !== undefined) this.check(slot, value);
      }
    }
    if (actual?.shared) {
      actual.shared.value = value;
      return value ?? condition;
    }
    for (let i = 1; i < h.length(condition); i += 2) {
      if (h.get(condition, i) !== key) continue;
      h.set(condition, i + 1, value ?? this.unbound);
      return value ?? condition;
    }
    fault('missing condition slot');
  }

  slot(condition: Word, name: string): Word | undefined {
    const w = this.world;
    return this.read(condition, w.keyword(name), this.lineage(w.types.of(condition)));
  }

  report(condition: Word): Word | undefined {
    for (const d of this.lineage(this.world.types.of(condition)))
      if (d.report !== undefined) return d.report;
  }

  private selectClass(spec: Word): { name: Word, check: boolean } {
    const w = this.world, h = w.heap;
    const nominal = (x: Word) => h.kind(x) === 'symbol' && w.types.derives(x, w.cl('CONDITION'));
    if (nominal(spec)) return { name: spec, check: false };
    // Prefer a class known to satisfy the whole constraint. A predicate may
    // read a slot, so delay uncertain membership until after initialization.
    return h.scope(keep => {
      const pending = [spec];
      let candidate: Word | undefined;
      for (const raw of pending) {
        const part = w.types.expanded(raw, keep);
        if (nominal(part)) {
          const answer = w.types.subtype(part, spec);
          if (answer === 'yes') return { name: part, check: false };
          if (answer === 'unknown') candidate ??= part;
        }
        if (h.kind(part) === 'pair') {
          const [op, ...args] = unpack(w, part);
          if (op === w.cl('OR') || op === w.cl('AND')) pending.push(...args);
        }
      }
      if (candidate !== undefined) return { name: candidate, check: true };
      typeFault(w, spec, 'SYMBOL', 'expected a condition type');
    });
  }

  make(spec: Word, initargs: Word[]): Word {
    const w = this.world, h = w.heap;
    return h.scope(keep => {
      keep(spec);
      for (const arg of initargs) keep(arg);
      const { name, check } = this.selectClass(spec), lineage = this.lineage(name);
      const effective = fields(lineage);
      const keys = [...effective.values()].flatMap(declarations => declarations.flatMap(d => d.keys));
      const supplied = parseKeywords(w, initargs, 0, keys);
      const evaluate = (fn: Word) => keep(this.machine.call(fn, [])[0] ?? w.nil);
      for (const d of lineage)
        for (const [arg, init] of d.defaults)
          if (!supplied.has(arg)) supplied.set(arg, evaluate(init));

      const data = [name];
      for (const [key, declarations] of effective) {
        const actual = declarations[0];
        let value: Word | undefined;
        for (const [arg, x] of supplied)
          if (declarations.some(d => d.keys.includes(arg))) { value = x; break; }
        if (value === undefined && !actual.shared) {
          const init = declarations.find(d => d.init !== undefined)?.init;
          if (init !== undefined) value = evaluate(init);
        }
        if (value !== undefined) {
          for (const decl of declarations) this.check(decl, value);
          if (actual.shared) actual.shared.value = value;
        }
        if (!actual.shared) data.push(key, value ?? this.unbound);
      }
      const result = keep(h.allocate('record', data));
      if (check && !w.types.matches(result, spec))
        typeFault(w, result, spec, 'constructed condition does not match its requested type');
      return result;
    });
  }
}
