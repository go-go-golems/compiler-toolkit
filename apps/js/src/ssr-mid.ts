// CTK-JS-032. The extra instruction belongs to this compilation's Mid definition.
// Its lifetime ends before the shared call graph and collector passes.
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { createMid, GC_ROOT, requireStandardMid, strict } from '@go-go-golems/ctk-mid';
import type { MidIR, MidRuntime } from '@go-go-golems/ctk-mid';
import { enumerationTargets } from './ssr-intrinsic.ts';
import { TAGGING } from './rtq/heap.ts';

const enumerationMid = () => createMid().op('ssr.enumerate', {
  args: 1, attrs: { target: 'int' }, effect: 'call', type: TAGGING.type,
  eval: strict('ssr.enumerate', (args, { target }, ctx: MidRuntime) => ctx.call(target, args)[0]),
});

type ExtendedModule = ModuleOf<ReturnType<typeof enumerationMid>>;

// RuntimeModule builds the standard subset. Keep the typed private module
// with its own projector instead of downcasting a caller-supplied module.
export function createEnumerationModule() {
  const extended = enumerationMid().module();
  const ir = extended as unknown as ModuleOf<MidIR>;
  return { ir, project: (program: ReadonlySet<string>) => project(extended, enumerationTargets(ir), program) };
}

function project(extended: ExtendedModule, { generic, guarded, ty }: ReturnType<typeof enumerationTargets>, program: ReadonlySet<string>): number {
  let selected = 0;
  for (const f of extended.fns) {
    if (!program.has(f.name)) {
      requireStandardMid(f);
      continue;
    }
    for (const v of f.values('call')) {
      if (v.attrs.func !== generic || v.attrs.eh) continue;
      if (v.args.length !== 1 || v.type !== ty) throw new Error('expected unary enumeration call');
      const op = v.replaceWith(b => {
        if (v.loc) b.loc(v.loc.where, v.loc.text);
        return b['ssr.enumerate'](v.arg(0), { target: guarded });
      });
      // GC_ROOT does not follow replacements automatically.
      if (GC_ROOT.has(v)) GC_ROOT.set(op, true);
    }
    for (const op of f.values('ssr.enumerate')) {
      if (op.arg(0).type !== ty || op.type !== ty || op.spec.effect !== 'call' || op.attrs.target !== guarded)
        throw new Error('invalid ssr.enumerate operation');
      const call = op.replaceWith(b => {
        if (op.loc) b.loc(op.loc.where, op.loc.text);
        return b.call(op.arg(0), { func: op.attrs.target, ty });
      });
      if (GC_ROOT.has(op)) GC_ROOT.set(call, true);
      selected++;
    }
    requireStandardMid(f);
  }
  return selected;
}
