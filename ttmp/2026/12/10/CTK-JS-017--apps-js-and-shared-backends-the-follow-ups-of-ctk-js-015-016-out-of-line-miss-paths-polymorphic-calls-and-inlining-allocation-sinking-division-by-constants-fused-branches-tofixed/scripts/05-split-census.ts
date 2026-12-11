// 05-split-census.ts (Track B) — what D10's split does to a program: compiled whole (with a profile when given), after
// mid's optimizer, then the native backend for x86-64 and AArch64 with the split off and on (`splitBranches`): the
// assembler's flag-materializing instructions (x86-64 setcc, AArch64 cset/csinc), conditional branches, and the mid
// branches by the kind of their condition after the split (the same census as 04, on what selection takes).
//
//   cd apps/js && node --conditions=ctk-source --stack-size=4000 $T/scripts/05-split-census.ts PROGRAM.js [PROFILE.json]
import { readFileSync } from 'node:fs';
import { legalizeMid, optimizeMid } from '@go-go-golems/ctk-mid';
import { compileMid } from '@go-go-golems/ctk-backend';
import { capture, compileWhole, importProgram, translate } from '../../../../../../apps/js/src/index.ts';
import { readProfile } from '../../../../../../apps/js/src/profile.ts';
import { splitBranches } from '../../../../../../packages/backend/src/common/branches.ts';

const [file, prof] = process.argv.slice(2);
type V = { kind: string; args: V[]; block: unknown; uses: V[] };
const c = capture(file!, { timeout: 120000 });
const { module } = translate(importProgram(c.listing, readFileSync(file!, 'utf8')));
const p = compileWhole(module, prof ? { profile: readProfile(readFileSync(prof, 'utf8')) } : {});
const ir = p.ir.clone();
optimizeMid(ir);

const CMP = /\.(eq|ne|lt_[su]|gt_[su]|le_[su]|ge_[su]|eqz|lt|gt|le|ge|is_null|add_overflow|sub_overflow|mul_overflow)$/;
function census(label: string, m: typeof ir) {
  const kinds = new Map<string, number>();
  let n = 0;
  for (const f of m.fns as unknown as { values(k: string): V[] }[])
    for (const t of f.values('br')) {
      const x = t.args[0]!;
      const k = CMP.test(x.kind) ? (x.block === t.block && x.uses.length === 1 ? 'compare, same block, one use' : 'compare, other block or uses') : x.kind;
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
      n++;
    }
  console.log(`${label}: ${n} branches`);
  for (const [k, v] of [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(`  ${k}\t${v}`);
}
const after = ir.clone();
after.apply(legalizeMid);
census('mid branches before the split (legalized)', after);
after.apply(splitBranches);
census('mid branches after the split', after);

for (const target of ['x64', 'a64'] as const) {
  for (const split of [false, true]) {
    const t0 = performance.now();
    const { asm } = compileMid(p.shell, ir.clone(), { target, splitBranches: split });
    const ms = performance.now() - t0;
    const lines = asm.split('\n');
    const count = (re: RegExp) => lines.filter(l => re.test(l)).length;
    const flags = target === 'x64' ? count(/^\s+set[a-z]+\s/) : count(/^\s+(cset|csetm)\s/);
    const jcc = target === 'x64' ? count(/^\s+j(?!mp)[a-z]+\s/) : count(/^\s+(b\.[a-z]+|cbn?z|tbn?z)\s/);
    const insns = count(/^\s+[a-z]/);
    console.log(`${target} split=${split}: ${flags} ${target === 'x64' ? 'setcc' : 'cset'}, ${jcc} conditional branches, ${insns} instructions (compileMid ${ms.toFixed(0)} ms, laptop)`);
  }
}
