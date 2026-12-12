// CTK-JS-034. Resolve before dead-function removal renumbers the module.
// Only the compiler's program functions may be rewritten. SSREnumerate itself
// must keep its direct call to the generic implementation.
import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR, ModuleMeta } from '@go-go-golems/ctk-mid';

export function enumerationTargets(ir: ModuleOf<MidIR>) {
  const { fnNames, funcTypes } = ir.meta as ModuleMeta;
  const generic = fnNames.indexOf('ForInEnumerate');
  const guarded = fnNames.indexOf('SSREnumerate');
  const a = funcTypes[generic], b = funcTypes[guarded];
  if (!a || !b || a.params.length !== 1 || a.results.length !== 1 ||
      b.params.length !== 1 || b.results.length !== 1 ||
      a.params[0] !== a.results[0] || a.params[0] !== b.params[0] || a.results[0] !== b.results[0])
    throw new Error('expected matching unary enumeration builtins');
  return { generic, guarded, ty: a.results[0] };
}

export function selectIntrinsicEnumeration(ir: ModuleOf<MidIR>, program: ReadonlySet<string>): number {
  const { generic, guarded } = enumerationTargets(ir);
  let selected = 0;
  for (const f of ir.fns) {
    if (!program.has(f.name)) continue;
    for (const v of f.values('call') as AnyValue[]) {
      if (v.attrs.func !== generic) continue;
      v.setAttr('func', guarded);
      selected++;
    }
  }
  return selected;
}
