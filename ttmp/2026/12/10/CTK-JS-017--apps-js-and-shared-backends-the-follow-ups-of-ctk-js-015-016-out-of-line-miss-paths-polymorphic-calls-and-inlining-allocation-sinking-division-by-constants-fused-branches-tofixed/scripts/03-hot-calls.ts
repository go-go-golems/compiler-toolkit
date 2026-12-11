// 03-hot-calls.ts — a kernel compiled whole as the native build compiles it (with its training profile when given,
// then mid's optimizer): per program function, its values, the values of its cold blocks, and the calls left in its
// hot (not cold) blocks by callee. What the inliner left, and which builtins the hot code still calls.
//
//   cd apps/js && node --conditions=ctk-source --stack-size=4000 $T/scripts/03-hot-calls.ts PROGRAM.js [PROFILE.json] [--no-opt] [--hist FN]
// --hist FN: also the kinds of FN's hot values (blocks not cold), most frequent first
import { readFileSync } from 'node:fs';
import { isCold, optimizeMid } from '@go-go-golems/ctk-mid';
import { capture, compileWhole, importProgram, translate } from '../../../../../../apps/js/src/index.ts';
import { readProfile } from '../../../../../../apps/js/src/profile.ts';

const argv = process.argv.slice(2);
const histAt = argv.indexOf('--hist');
const histFn = histAt >= 0 ? argv[histAt + 1] : null;
const [file, prof] = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--hist');
type V = { kind: string; attrs: Record<string, unknown> };
type Fn = { name: string; blocks: { values(): V[] }[] };
const c = capture(file!, { timeout: 120000 });
const { module } = translate(importProgram(c.listing, readFileSync(file!, 'utf8')));
const p = compileWhole(module, prof ? { profile: readProfile(readFileSync(prof, 'utf8')) } : {});
const ir = p.ir.clone();
if (!process.argv.includes('--no-opt')) optimizeMid(ir);
const names = (ir.meta as { fnNames: string[] }).fnNames;
for (const f of ir.fns as unknown as Fn[]) {
  if (!f.name.includes('#')) continue;
  let values = 0;
  let cold = 0;
  const calls = new Map<string, number>();
  for (const blk of f.blocks) {
    values += blk.values().length;
    if (isCold(blk)) {
      cold += blk.values().length;
      continue;
    }
    for (const v of blk.values())
      if (v.kind === 'call' || v.kind === 'call_indirect') {
        const n = v.kind === 'call' ? names[v.attrs.func as number]! : 'call_indirect';
        calls.set(n, (calls.get(n) ?? 0) + 1);
      }
  }
  if (f.name === histFn) {
    const h = new Map<string, number>();
    for (const blk of f.blocks) if (!isCold(blk)) for (const v of blk.values()) h.set(v.kind, (h.get(v.kind) ?? 0) + 1);
    console.log(`${f.name} hot kinds: ${[...h].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  }
  console.log(`${f.name}: ${values} values, ${cold} cold; hot calls: ${[...calls].map(([n, k]) => `${n}×${k}`).join(' ') || '—'}`);
}
