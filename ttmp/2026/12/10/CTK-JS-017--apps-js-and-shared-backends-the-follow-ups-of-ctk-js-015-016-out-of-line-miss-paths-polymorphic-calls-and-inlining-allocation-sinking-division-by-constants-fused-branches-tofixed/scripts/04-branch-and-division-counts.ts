// 04-branch-and-division-counts.ts — in a program's mid after mid's optimizer (what the backends take), the branches by
// the kind of their condition (a compare the selector fuses; an and/or of values, which it does not), how many of those
// sit in hot blocks, and the integer divisions and remainders by a constant that is not a power of two.
//
//   cd apps/js && node --conditions=ctk-source --stack-size=4000 $T/scripts/04-branch-and-division-counts.ts PROGRAM.js|RUNG [PROFILE.json]
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isCold, optimizeMid } from '@go-go-golems/ctk-mid';
import { bundle } from '../../../../../../apps/js/ladder/ladder.ts';
import { fetchLadder, MANIFEST } from '../../../../../../apps/js/ladder/fetch.ts';
import { capture, compileWhole, importProgram, translate } from '../../../../../../apps/js/src/index.ts';
import { readProfile } from '../../../../../../apps/js/src/profile.ts';

const [what, prof] = process.argv.slice(2);
type V = { kind: string; args: V[]; attrs: Record<string, unknown>; uses: V[]; block: unknown };
type Fn = { name: string; blocks: { values(): V[] }[] };
const work = mkdtempSync(join(tmpdir(), 'ctk-js-017-'));
try {
  const file = what!.endsWith('.js') ? what! : bundle(MANIFEST.rungs.find(r => r.name === what)!, fetchLadder(), work);
  const c = capture(file, { timeout: 120000 });
  const { module } = translate(importProgram(c.listing, readFileSync(file, 'utf8')));
  const p = compileWhole(module, prof ? { profile: readProfile(readFileSync(prof, 'utf8')) } : {});
  const ir = p.ir.clone();
  optimizeMid(ir);
  const CMP = /\.(eq|ne|lt_[su]|gt_[su]|le_[su]|ge_[su]|eqz|lt|gt|le|ge)$/;
  const conds = new Map<string, [number, number]>();
  const divs = new Map<string, number>();
  const isPow2 = (k: bigint) => k > 0n && (k & (k - 1n)) === 0n;
  for (const f of ir.fns as unknown as Fn[]) {
    for (const blk of f.blocks) {
      const hot = !isCold(blk);
      for (const v of blk.values()) {
        if (v.kind === 'br') {
          const c0 = v.args[0]!;
          const k = CMP.test(c0.kind) ? (c0.block === v.block && c0.uses.length === 1 ? 'compare (fused)' : 'compare (not fused: other uses or block)') : c0.kind === 'i32.and' || c0.kind === 'i32.or' ? `${c0.kind} of ${c0.args.map(a => (CMP.test(a.kind) ? 'cmp' : a.kind)).join(', ')}` : `other (${c0.kind})`;
          const n = conds.get(k) ?? [0, 0];
          n[0]++;
          if (hot) n[1]++;
          conds.set(k, n);
        }
        if (/^i(32|64)\.(div|rem)_[su]$/.test(v.kind)) {
          const d = v.args[1]!;
          if (d.kind.endsWith('.const')) {
            const k = BigInt(d.attrs.value as never);
            const abs = k < 0n ? -k : k;
            if (!isPow2(abs)) divs.set(`${v.kind} by ${k}${hot ? '' : ' (cold)'}`, (divs.get(`${v.kind} by ${k}${hot ? '' : ' (cold)'}`) ?? 0) + 1);
          }
        }
      }
    }
  }
  console.log(`${what}${prof ? ' (profile)' : ''}: branches by condition (all, hot)`);
  for (const [k, [n, h]] of [...conds].sort((a, b) => b[1][0] - a[1][0]).slice(0, 14)) console.log(`  ${k}\t${n}\t${h}`);
  console.log('divisions and remainders by a constant not a power of two:');
  for (const [k, n] of [...divs].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${k}\t${n}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
