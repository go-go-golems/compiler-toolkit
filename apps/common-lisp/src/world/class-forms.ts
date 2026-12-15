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

export function fields(lineage: Definition[]) {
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
