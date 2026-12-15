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
  m.define('CLASS-OF', 1, ([value]) => [types.classOf(value)]);
  generics.builtin(w.cl('CLASS-NAME'), [meta], ([cls]) => {
    const name = types.className(cls);
    if (name === undefined) typeFault(w, cls, 'CLASS', 'expected a class');
    return [name];
  });
  generics.builtin(w.setter(w.cl('CLASS-NAME')), [types.requireClass(w.t), meta],
    ([name, cls]) => [types.setClassName(cls, name)]);
}
