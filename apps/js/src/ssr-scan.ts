// CTK-JS-039. A literal makes the scan worth installing. It cannot establish
// which RegExpData an actual call will receive; SSRScanHTML checks that again.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR, ModuleMeta } from '@go-go-golems/ctk-mid';
import type { TjsIR } from './tjs.ts';

const Scan = tk.ir('html-scan').use(tk.frag.cfg)
  .op('unit', { attrs: { code: 'int' } })
  .op('one_of', { args: '*' })
  .op('first_match', { args: 2 })
  .op('html_bounds', { args: 1 });

// Only a positive class of literal ASCII units, without flags, ranges or escapes.
export function htmlScanPlan(pattern: string, flags: string): boolean {
  if (flags || pattern.length !== 7 || !/^\x5b["'&<>]+\x5d$/.test(pattern)) return false;
  const region = Scan.module().fn('first', ['subject'], (b, subject) => {
    const units = pattern.slice(1, -1).split('').map(c => b.unit(c.charCodeAt(0)));
    b.ret(b.first_match(subject, b.one_of(...units)));
  });
  const match = region.values('first_match')[0];
  const units = match.arg(1).args.map(v => v.attrs.code);
  // The precompiled scalar loop and its runtime guard use this exact spelling.
  if (String.fromCharCode(...units) !== '"\'&<>') return false;
  match.replaceWith(b => b.html_bounds(match.arg(0)));
  region.apply(tk.std.dce).apply(tk.std.verifySSA);
  const [scan, ret] = region.values();
  return scan.kind === 'html_bounds' && scan.arg(0) === region.params[0] && ret.kind === 'ret' && ret.arg(0) === scan;
}

export function selectScan(tjs: ModuleOf<TjsIR>, ir: ModuleOf<MidIR>): number {
  const eligible = tjs.fns.some(f => (f.values() as AnyValue[]).some(v =>
    v.kind === 'runtime_call' && v.attrs.builtin === 'JSCreateRegExpLiteral' &&
    v.arg(0).kind === 'string_constant' && v.arg(1).kind === 'string_constant' &&
    htmlScanPlan(v.arg(0).attrs.value, v.arg(1).attrs.value)));
  if (!eligible) return 0;
  const { fnNames, funcTypes } = ir.meta as ModuleMeta;
  const raw = fnNames.indexOf('RegExpExecRaw');
  const fast = fnNames.indexOf('SSRScanHTML');
  if (raw < 0 || fast < 0 || funcTypes[raw] !== funcTypes[fast]) throw new Error('incompatible raw regexp calls');
  let selected = 0;
  for (const call of ir.fn('RegExpBuiltinExec').values('call')) {
    if (call.attrs.func !== raw) continue;
    call.setAttr('func', fast);
    selected++;
  }
  return selected;
}
