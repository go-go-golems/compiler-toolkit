import { isString } from './array-text.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { unpack } from './list.ts';
import { functionName } from './syntax.ts';
import type { Syntax } from './syntax.ts';
import type { World } from './world.ts';

export type Slot = {
  name: Word;
  keys: Word[];
  init?: Word;
  type?: Word;
  doc?: Word;
  shared?: { value?: Word };
};
export type Access = { write: boolean; slot: Word };
export type Definition = {
  slots: Map<Word, Slot>;
  defaults: Map<Word, Word>;
  access: Map<Word, Access>;
  report?: Word;
  doc?: Word;
};
export const definition = (): Definition => ({ slots: new Map(), defaults: new Map(), access: new Map() });

export type Effective = {
  name: Word; keys: Set<Word>; types: Word[]; init?: Word;
  shared?: Slot['shared']; index: number;
};
export type Fields = {
  slots: ReadonlyMap<Word, Effective>; size: number;
  defaults: ReadonlyMap<Word, Word>; initargs: Word[];
};

/** The first declaration in precedence order selects allocation. Other
 * declarations can supply missing initializers, more keys and constraints.
 * No part of this calculation calls Lisp or reads a shared cell's value. */
export function fields(lineage: readonly Definition[]): Fields {
  const slots = new Map<Word, Effective>(), defaults = new Map<Word, Word>();
  const initargs = new Set<Word>();
  let size = 0;
  for (const d of lineage) {
    for (const { name, shared, init, type, keys } of d.slots.values()) {
      let slot = slots.get(name);
      if (!slot) {
        slot = { name, shared, index: shared ? -1 : size++, types: [], keys: new Set() };
        slots.set(name, slot);
      }
      slot.init ??= init;
      if (type !== undefined) slot.types.push(type);
      for (const key of keys) { slot.keys.add(key); initargs.add(key); }
    }
    for (const [key, fn] of d.defaults) if (!defaults.has(key)) defaults.set(key, fn);
  }
  return { slots, size, defaults, initargs: [...initargs] };
}

export function slotNames(layout: Fields, localOnly: boolean) {
  const names: Word[] = [];
  for (const slot of layout.slots.values()) if (!localOnly || !slot.shared) names.push(slot.name);
  return names;
}

export function suppliedValue(slot: Effective, supplied: Map<Word, Word>) {
  for (const [key, value] of supplied) if (slot.keys.has(key)) return value;
}

export function checkSlot(w: World, slot: Effective, value: Word, message = 'invalid slot value') {
  if (!slot.types.length) return;
  // A SATISFIES predicate may replace a definition before later constraints run.
  w.heap.scope(keep => {
    keep(value);
    for (const type of slot.types) keep(type);
    for (const type of slot.types) if (!w.types.matches(value, type)) typeFault(w, value, type, message);
  });
}

export function* definitionEdges(d: Definition) {
  if (d.report !== undefined) yield d.report;
  if (d.doc !== undefined) yield d.doc;
  yield* d.defaults.keys();
  yield* d.defaults.values();
  yield* d.access.keys();
  for (const slot of d.slots.values()) {
    yield slot.name;
    yield* slot.keys;
    if (slot.init !== undefined) yield slot.init;
    if (slot.type !== undefined) yield slot.type;
    if (slot.doc !== undefined) yield slot.doc;
    if (slot.shared?.value !== undefined) yield slot.shared.value;
  }
}

export function* fieldEdges(layout: Fields) {
  yield* layout.defaults.keys();
  yield* layout.defaults.values();
  yield* layout.initargs;
  for (const slot of layout.slots.values()) {
    yield slot.name;
    yield* slot.types;
    if (slot.init !== undefined) yield slot.init;
    if (slot.shared?.value !== undefined) yield slot.shared.value;
  }
}

/** Compile only executable subforms. Names, slot types and initialization
 * keys are literal syntax. The same constructor runs in the target session. */
export function classForm(s: Syntax, args: Word[], condition: boolean): Word {
  const label = condition ? 'condition' : 'class';
  if (args.length < 3) fault('class definition requires a name, parents and slots');
  const [name, parents, slots, ...options] = args;
  const w = s.world;
  const thunk = (value: Word) => s.call('FUNCTION', s.call('LAMBDA', w.nil, value));
  const eachPair = (words: Word[], emit: (key: Word, value: Word) => Word) => {
    if (words.length % 2) fault(`expected ${label} option pairs`);
    const entries: Word[] = [];
    for (let i = 0; i < words.length; i += 2) entries.push(s.quote(words[i]), emit(words[i], words[i + 1]));
    return entries;
  };
  const fields = s.items(slots).map(item => {
    const [slot, ...rest] = w.heap.kind(item) === 'symbol' ? [item] : s.items(item);
    if (slot === undefined) fault(`missing ${label} slot name`);
    return s.call('LIST', s.quote(slot), ...eachPair(rest, (k, v) => k === w.keyword('INITFORM') ? thunk(v) : s.quote(v)));
  });
  const settings = options.map(option => {
    const [key, ...values] = s.items(option);
    if (key === w.keyword('DEFAULT-INITARGS'))
      return s.call('LIST', s.quote(key), ...eachPair(values, (_, value) => thunk(value)));
    if (values.length !== 1) fault(`expected one ${label} option value`);
    const value = values[0];
    return s.call('LIST', s.quote(key), condition && key === w.keyword('REPORT') && !isString(w.heap, value)
      ? s.call('FUNCTION', value) : s.quote(value));
  });
  const install = s.internal(condition ? 'INSTALL-CONDITION' : 'INSTALL-CLASS',
    s.quote(name), s.quote(parents), s.call('LIST', ...fields), ...settings);
  const compile = w.keyword('COMPILE-TOPLEVEL'), load = w.keyword('LOAD-TOPLEVEL'), execute = w.keyword('EXECUTE');
  if (condition) return s.call('EVAL-WHEN', s.list(compile, load, execute), install);
  // In a file the type must be visible for specializers during compilation.
  // Publish its identity without executing user initializers in that phase.
  const declare = s.internal('DECLARE-CLASS', s.quote(name), s.quote(parents));
  return s.call('PROGN', s.call('EVAL-WHEN', s.list(compile), declare),
    s.call('EVAL-WHEN', s.list(load, execute), install));
}

/** Both kinds of classes have direct slot declarations. Layout, storage
 * and the class-specific initialization protocols operate on these values. */
export function decodeDefinition(w: World, specs: Word, options: Word[], condition: boolean): Definition {
  const label = condition ? 'condition' : 'class';
  const h = w.heap;
  const symbol = (x: Word) => {
    if (h.kind(x) !== 'symbol') typeFault(w, x, 'SYMBOL', `expected ${label} symbol`);
    return x;
  };
  const keyword = (x: Word) => {
    const s = w.symbol(symbol(x));
    if (s.home !== w.package('KEYWORD')) fault(`expected a ${label} option keyword`);
    return s.name;
  };
  const d = definition();
  for (const spec of unpack(w, specs)) {
    const [key, ...pairs] = unpack(w, spec);
    if (d.slots.has(symbol(key))) fault(`duplicate ${label} slot`);
    const slot: Slot = { name: key, keys: [] };
    d.slots.set(key, slot);
    const seen = new Set<string>();
    for (let i = 0; i < pairs.length; i += 2) {
      const op = keyword(pairs[i]), x = pairs[i + 1];
      if (seen.has(op)) fault(`duplicate ${label} slot option ` + op);
      switch (op) {
        case 'INITARG': slot.keys.push(symbol(x)); continue;
        case 'READER': case 'ACCESSOR':
          if (symbol(x) === w.nil) fault(`missing ${label} reader name`);
          d.access.set(x, { write: false, slot: key });
          if (op === 'ACCESSOR') d.access.set(w.setter(x), { write: true, slot: key });
          continue;
        case 'WRITER': d.access.set(functionName(w, x), { write: true, slot: key }); continue;
        case 'ALLOCATION':
          if (x === w.keyword('CLASS')) slot.shared = {};
          else if (x !== w.keyword('INSTANCE')) fault(`unknown ${label} slot allocation`);
          break;
        case 'INITFORM': slot.init = x; break;
        case 'TYPE': slot.type = x; break;
        case 'DOCUMENTATION': slot.doc = x; break;
        default: fault(`unknown ${label} slot option ` + op);
      }
      seen.add(op);
    }
  }
  const seen = new Set<string>();
  for (const option of options) {
    const [key, ...values] = unpack(w, option);
    const op = keyword(key);
    if (seen.has(op)) fault(`duplicate ${label} option ` + op);
    seen.add(op);
    if (condition && op === 'REPORT') d.report = values[0];
    else if (op === 'DOCUMENTATION') d.doc = values[0];
    else if (!condition && op === 'METACLASS') {
      if (values[0] !== w.cl('STANDARD-CLASS')) fault('expected STANDARD-CLASS metaclass');
    } else if (op === 'DEFAULT-INITARGS') {
      for (let i = 0; i < values.length; i += 2) {
        const arg = symbol(values[i]);
        if (d.defaults.has(arg)) fault(`duplicate ${label} default`);
        d.defaults.set(arg, values[i + 1]);
      }
    } else fault(`unknown ${label} option ` + op);
  }
  return d;
}
