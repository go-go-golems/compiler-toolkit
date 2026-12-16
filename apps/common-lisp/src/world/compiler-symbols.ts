import type { Conditions } from './conditions.ts';
import { Environment } from './environment.ts';
import { list, unpack } from './list.ts';
import { parseKeywords } from './keywords.ts';
import { functionName, occurrence, Syntax } from './syntax.ts';
import { isString } from './array-text.ts';
import { eql } from './equality.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';

// CLHS 3.1.2.1.2.1. This is the language category, independent of whether
// the compiler also has direct lowering rules for ordinary macro forms.
const operators = new Set([
  'BLOCK', 'CATCH', 'EVAL-WHEN', 'FLET', 'FUNCTION', 'GO', 'IF', 'LABELS',
  'LET', 'LET*', 'LOAD-TIME-VALUE', 'LOCALLY', 'MACROLET', 'MULTIPLE-VALUE-CALL',
  'MULTIPLE-VALUE-PROG1', 'PROGN', 'PROGV', 'QUOTE', 'RETURN-FROM', 'SETQ',
  'SYMBOL-MACROLET', 'TAGBODY', 'THE', 'THROW', 'UNWIND-PROTECT',
]);

export function specialOperator(w: World, word: Word) {
  const { name } = w.symbol(word);
  return operators.has(name) && w.cl(name) === word;
}

/** Recognize the required constant classes without evaluating user forms or
 * executing expansion-time side effects for an optional optimization. */
function constant(w: World, form: Word) {
  switch (w.heap.kind(form)) {
    case 'symbol': return w.symbol(form).value.constant;
    case 'pair': return w.heap.get(form, 0) === w.cl('QUOTE');
    default: return true;
  }
}

export function installCompilerSymbols(macros: MacroRuntime) {
  const { world: w, machine } = macros, { heap, nil, t } = w;
  machine.define('SPECIAL-OPERATOR-P', 1, ([symbol]) => {
    if (heap.kind(symbol) !== 'symbol') typeFault(w, symbol, 'SYMBOL', 'expected a symbol');
    return [specialOperator(w, symbol) ? t : nil];
  });
  machine.define('CONSTANTP', [1, 2], ([form]) => [constant(w, form) ? t : nil]);
  machine.define('CTK:DEFINE-CONSTANT', 3, ([name, value, doc]) => {
    const symbol = w.symbol(name);
    if (!symbol.value.constant) symbol.value.defineConstant(value);
    else if (!eql(heap, symbol.value.get(), value)) fault('different value for constant ' + symbol.name);
    if (doc !== nil) symbol.documentation('VARIABLE').set(doc);
    return [name];
  });
  macros.macro('DEFCONSTANT', (s, args) => {
    const [name, value, doc = nil] = args;
    if (args.length < 2 || args.length > 3 || heap.kind(name) !== 'symbol' ||
      (args.length === 3 && !isString(heap, doc)))
      fault('expected a constant name, value and optional documentation string');
    const phases = s.list(w.keyword('COMPILE-TOPLEVEL'), w.keyword('LOAD-TOPLEVEL'), w.keyword('EXECUTE'));
    return s.call('EVAL-WHEN', phases, s.internal('DEFINE-CONSTANT', s.quote(name), value, doc));
  });
}

/** COMPILE receives live Lisp objects. Compiling the FUNCTION form in an
 * empty lexical environment preserves literal identity. A compiled file,
 * in contrast, must relocate its constants into a destination world. */
export function installCompilation(macros: MacroRuntime, conditions: Conditions) {
  const { world: w, machine } = macros, { heap, nil, t } = w;
  // CTK issues every diagnostic immediately. There are no deferred
  // warnings to transfer to an outer unit. Evaluate :OVERRIDE exactly
  // once, even with an empty body, and preserve all body values.
  macros.macro('WITH-COMPILATION-UNIT', (s, [options, ...body]) => {
    if (options === undefined) fault('expected a compilation unit option list');
    const key = w.keyword('OVERRIDE');
    const args = parseKeywords(w, unpack(w, options), 0, [key]);
    return s.call('PROGN', args.get(key) ?? nil, s.call('PROGN', ...body));
  });
  machine.define('COMPILE', [1, 2], ([name, definition]) => heap.scope(keep => {
    const id = functionName(w, name), sym = w.symbol(id);
    const binding = sym.macro.bound ? sym.macro : sym.function;
    return conditions.compiling(() => {
      let fn = definition;
      if (fn === undefined) fn = binding.bound ? binding.get() : machine.fn(id);
      if (heap.kind(fn) !== 'closure') {
        if (heap.kind(fn) !== 'pair' || heap.get(fn, 0) !== w.cl('LAMBDA'))
          fault('COMPILE expected a function or lambda expression');
        const form = new Syntax(w, keep).call('FUNCTION', fn);
        const site = { file: '<compile>', start: 0, end: 0 };
        fn = keep(macros.evaluate(occurrence(w, form, site), new Environment())[0]);
      }
      if (name === nil) return fn;
      binding.set(fn);
      return name;
    });
  }));
  machine.define('FUNCTION-LAMBDA-EXPRESSION', 1, ([fn]) => {
    const { name, closes } = machine.functionInfo(fn);
    const accessor = name === undefined ? undefined : w.symbol(name).accessor;
    // Source forms are released after resolution. The code and capture
    // list remain live as long as this closure reaches its pool.
    return [nil, closes ? t : nil, accessor === undefined ? name ?? nil : list(heap, [w.cl('SETF'), accessor])];
  });
}
