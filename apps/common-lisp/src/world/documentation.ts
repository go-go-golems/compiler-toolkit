import { isString, text } from './array-text.ts';
import { typeFault } from './faults.ts';
import type { MethodTable } from './generics.ts';
import type { Word } from './heap.ts';
import type { Machine } from './machine.ts';
import { functionName } from './syntax.ts';
import type { World } from './world.ts';

/** Name queries resolve the current definition. An already obtained
 * object keeps its own documentation even after the name is reused. */
export function installDocumentation(w: World, machine: Machine, methods: MethodTable) {
  const { heap: h, nil, types } = w;
  const any = types.requireClass(w.t), name = w.cl('DOCUMENTATION');
  const change = (value: Word | undefined) => {
    if (value === undefined) return undefined;
    if (value === nil) return null;
    if (!isString(h, value)) typeFault(w, value, 'STRING', 'expected a documentation string');
    return text(h, value);
  };
  const contents = (doc: string | null | undefined) => doc == null ? nil : h.string(doc);
  const object = (x: Word, _kind: Word, value?: Word) =>
    contents(machine.documentation(x, change(value)));
  const bind = (category: string, access: (x: Word, kind: Word, value?: Word) => Word) => {
    const cls = types.requireClass(w.cl(category));
    methods.builtin(name, [cls, any], ([x, role]) => [access(x, role)]);
    methods.builtin(w.setter(name), [any, cls, any], ([value, x, role]) => {
      access(x, role, value);
      return [value];
    });
  };
  const named = (x: Word, kind: Word, value?: Word): Word => {
    const sym = w.symbol(functionName(w, x));
    const role = w.symbol(kind).name;
    if (role === 'TYPE') {
      const cls = types.findClass(x);
      if (cls !== undefined && (types.isStandard(cls) || types.derives(x, w.cl('CONDITION'))))
        return object(cls, kind, value);
    }
    const binding = role === 'FUNCTION' ? (sym.macro.bound ? sym.macro : sym.function)
      : role === 'COMPILER-MACRO' ? sym.compilerMacro : role === 'SETF' ? sym.setfExpander
      : role === 'METHOD-COMBINATION' ? sym.methodCombination : undefined;
    if (binding?.bound) return object(binding.get(), kind, value);
    const cell = sym.documentation(role);
    if (value === nil) cell.clear();
    else if (value !== undefined) { change(value); cell.set(value); }
    return cell.bound ? cell.get() : nil;
  };

  bind('SYMBOL', named);
  bind('CONS', named);
  bind('PACKAGE', (x, _role, value) => {
    const pkg = w.packageObject(x)!;
    if (value !== undefined) pkg.documentation = change(value) ?? undefined;
    return contents(pkg.documentation);
  });
  bind('CLASS', (cls, role, value) => {
    const symbol = types.className(cls);
    if (symbol !== undefined && w.structures.get(symbol)?.identity === cls)
      return named(symbol, w.cl('TYPE'), value);
    return object(cls, role, value);
  });
  bind('FUNCTION', object);
  bind('METHOD', object);
  bind('METHOD-COMBINATION', object);
}
