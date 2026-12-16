import { integer } from './bounds.ts';
import { specialOperator } from './compiler-symbols.ts';
import { isString, text } from './array-text.ts';
import { typeFault } from './faults.ts';
import type { World } from './world.ts';
import type { Machine } from './machine.ts';
import type { Word } from './heap.ts';
import type { Registration } from './primitives.ts';
import { list, nconc } from './list.ts';
import { functionName } from './syntax.ts';

/** Operations requiring access to the active dynamic environment or the VM. */
export function installCalls(world: World, machine: Machine, { one, test }: Registration) {
  const { heap, nil } = world;
  one('SYMBOL-VALUE', 1, ([name]) => machine.value(name));
  test('BOUNDP', 1, ([name]) => machine.bound(name));
  one('SET', 2, ([name, value]) => { machine.assign(name, value); return value; });
  one('MAKUNBOUND', 1, ([name]) => { machine.assign(name); return name; });
  // Reflection can inspect bindings which are not ordinary call targets.
  // Use the expander for a macro and the symbol for a special operator.
  function definition(name: Word) {
    if (heap.kind(name) !== 'symbol') typeFault(world, name, 'SYMBOL', 'expected a symbol');
    const sym = world.symbol(name);
    if (sym.macro.bound) return sym.macro.get();
    if (specialOperator(world, name)) return name;
    return machine.fn(name);
  }
  one('SYMBOL-FUNCTION', 1, ([name]) => definition(name));
  one('FDEFINITION', 1, ([name]) => definition(functionName(world, name)));
  test('FBOUNDP', 1, ([name]) => {
    const sym = world.symbol(functionName(world, name));
    return sym.function.bound || sym.macro.bound || specialOperator(world, sym.word);
  });
  one('FMAKUNBOUND', 1, ([name]) => {
    const sym = world.symbol(functionName(world, name));
    sym.function.clear();
    sym.macro.clear();
    return name;
  });
  for (const op of ['FDEFINITION', 'SYMBOL-FUNCTION']) {
    machine.install(world.setter(world.cl(op)), ([fn, name]) => {
      const sym = world.symbol(op === 'FDEFINITION' ? functionName(world, name) : name);
      if (heap.kind(fn) !== 'closure') typeFault(world, fn, 'FUNCTION', 'expected a function definition');
      sym.macro.clear();
      sym.function.set(fn);
      return [fn];
    });
  }

  const constant = machine.binder(value => [value], 'CONSTANTLY');
  const complement = machine.binder((predicate, args) =>
    [(machine.call(predicate, args)[0] ?? nil) === nil ? world.t : nil], 'COMPLEMENT');
  one('CONSTANTLY', 1, ([value]) => constant(value));
  one('COMPLEMENT', 1, ([predicate]) => complement(predicate));

  const counter = world.cl('*GENSYM-COUNTER*');
  world.symbol(counter).special = true;
  if (!machine.bound(counter)) machine.assign(counter, heap.integer(0n));
  one('GENSYM', [0, 1], ([arg]) => {
    const prefix = arg !== undefined && isString(heap, arg) ? text(heap, arg) : undefined;
    const increment = arg === undefined || prefix !== undefined;
    const value = increment ? machine.value(counter) : arg;
    if (!integer(heap.kind(value)) || heap.integerValue(value) < 0n) {
      const natural = world.cl('UNSIGNED-BYTE');
      const type = increment ? natural : list(heap, [world.cl('OR'), world.cl('STRING'), natural]);
      typeFault(world, value, type, 'expected a nonnegative gensym counter or string prefix');
    }
    const n = heap.integerValue(value);
    if (increment) machine.assign(counter, heap.integer(n + 1n));
    return world.uninterned((prefix ?? 'G') + n);
  });

  for (const op of ['MAPCAR', 'MAPLIST', 'MAPC', 'MAPL', 'MAPCAN', 'MAPCON']) {
    const tails = op === 'MAPLIST' || op === 'MAPL' || op === 'MAPCON';
    const discard = op === 'MAPC' || op === 'MAPL';
    const destructive = op === 'MAPCAN' || op === 'MAPCON';
    one(op, [2], ([fn, ...cursors]) => heap.scope(keep => {
      const first = cursors[0], results: Word[] = [];
      while (!cursors.includes(nil)) {
        for (const x of cursors) if (heap.kind(x) !== 'pair') typeFault(world, x, 'LIST', 'expected a list in ' + op);
        const args = tails ? cursors : cursors.map(cell => heap.get(cell, 0));
        const packet = machine.call(fn, args);
        if (!discard) results.push(keep(packet[0] ?? nil));
        cursors = cursors.map(cell => heap.get(cell, 1));
      }
      return discard ? first : destructive ? nconc(heap, results) : list(heap, results);
    }));
  }
}
