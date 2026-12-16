import type { ForeignSlots } from './classes.ts';
import type { ConditionClasses } from './condition-classes.ts';
import { structureStart } from './structures.ts';
import { fault, typeFault } from './faults.ts';
import type { MethodTable } from './generics.ts';
import type { Machine } from './machine.ts';
import { checked } from './primitives.ts';
import type { World } from './world.ts';

export function installClassNames(w: World, m: Machine, generics: MethodTable) {
  const { types } = w;
  const meta = types.requireClass(w.cl('CLASS'));
  m.define('FIND-CLASS', [1, 3], ([name, error = w.t]) => {
    if (w.heap.kind(name) !== 'symbol') typeFault(w, name, 'SYMBOL', 'expected a class name');
    const found = types.findClass(name);
    if (found === undefined && error !== w.nil) fault('unknown class ' + w.symbol(name).name, 'ERROR');
    return [found ?? w.nil];
  });
  m.install(w.setter(w.cl('FIND-CLASS')), checked('(SETF FIND-CLASS)', [2, 4],
    ([cls, name]) => [types.bindClass(name, cls)]));
  generics.builtin(w.cl('ALLOCATE-INSTANCE'), [types.requireClass(w.cl('STRUCTURE-CLASS'))], ([cls]) => {
    const shape = w.structures.get(types.className(cls)!);
    if (!shape || shape.identity !== cls || shape.shape !== 'record') fault('expected a structure definition', 'ERROR');
    const data = shape.fields.map(() => w.nil);
    return [w.heap.allocate('record', [shape.name, cls, ...data])];
  }, { rest: true, initargs: true });
  m.define('CLASS-OF', 1, ([value]) => [types.classOf(value)]);
  generics.builtin(w.cl('CLASS-NAME'), [meta], ([cls]) => {
    const name = types.className(cls);
    if (name === undefined) typeFault(w, cls, 'CLASS', 'expected a class');
    return [name];
  });
  generics.builtin(w.setter(w.cl('CLASS-NAME')), [types.requireClass(w.t), meta],
    ([name, cls]) => [types.setClassName(cls, name)]);
}

/** These storage operations preserve each existing record layout. The
 * public slot protocol decides how to handle missing and unbound slots. */
export function recordSlots(w: World, conditions: ConditionClasses): ForeignSlots {
  const { structures, heap, types } = w;
  return {
    has: (obj, key) => structures.of(obj)?.fields.some(f => f.name === key) ?? conditions.has(obj, key),
    names: (obj, localOnly) => structures.of(obj)?.fields.map(f => f.name) ?? conditions.names(obj, localOnly),
    allocate(cls) {
      const name = types.className(cls);
      if (name !== undefined && types.derives(name, w.cl('CONDITION'))) return conditions.allocate(name);
    },
    read(obj, key) {
      const shape = structures.of(obj);
      if (!shape) return conditions.read(obj, key);
      const i = shape.fields.findIndex(f => f.name === key);
      return heap.get(obj, structureStart + i);
    },
    write(obj, key, value) {
      const shape = structures.of(obj);
      if (!shape) { conditions.write(obj, key, value); return; }
      if (value === undefined) fault('cannot unbind a structure slot', 'ERROR');
      const i = shape.fields.findIndex(f => f.name === key);
      structures.access(shape, heap.integer(BigInt(i)), obj, value);
    },
    make(cls, args) {
      const name = types.className(cls);
      if (name !== undefined && types.derives(name, w.cl('CONDITION'))) return conditions.make(name, args);
    },
  };
}
