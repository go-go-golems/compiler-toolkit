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
