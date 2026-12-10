// 01-miss-path-anatomy.ts — what the inline caches' miss paths cost in a program's mid, after compileWhole (the precise
// root pass included, before mid's optimizer): per function, its values, the values of its cold blocks, its calls of
// the IC miss handlers, the root-stack saves (value and zero stores) and reloads, and its block parameters.
//
//   cd apps/js && node --conditions=ctk-source --stack-size=4000 $T/scripts/01-miss-path-anatomy.ts [RUNG|FILE.js] [--no-ics] [--top N]
//
// RUNG is a ladder rung (default react); FILE.js a program captured under node 22.23.5. Counts only, no times.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isCold } from '@go-go-golems/ctk-mid';
import { bundle } from '../../../../../../apps/js/ladder/ladder.ts';
import { fetchLadder, MANIFEST } from '../../../../../../apps/js/ladder/fetch.ts';
import { capture, compileWhole, importProgram, translate } from '../../../../../../apps/js/src/index.ts';

const args = process.argv.slice(2);
const ics = !args.includes('--no-ics');
const topAt = args.indexOf('--top');
const top = topAt >= 0 ? Number(args[topAt + 1]) : 8;
const what = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--top') ?? 'react';
const MISS = new Set(['LoadICMiss', 'StoreICMiss', 'DefineICMiss', 'LoadGlobalICMiss', 'LoadGlobalInsideTypeofICMiss', 'CopyDoubleBox', 'JSGetKeyed', 'JSSetKeyed', 'GetProperty']);
type V = { kind: string; args: V[]; attrs: Record<string, unknown>; type: string };
type Blk = { values(): V[]; params: V[]; terminator?: V & { edges?: { block: Blk; args: V[] }[] } };
type Fn = { name: string; blocks: Blk[] };

const work = mkdtempSync(join(tmpdir(), 'ctk-js-017-'));
try {
  let file = what;
  if (!what.endsWith('.js')) file = bundle(MANIFEST.rungs.find(r => r.name === what)!, fetchLadder(), work);
  const c = capture(file, { timeout: 120000 });
  const { module } = translate(importProgram(c.listing, readFileSync(file, 'utf8')));
  const p = compileWhole(module, { ics });
  const names = (p.ir.meta as { fnNames: string[] }).fnNames;
  const rows = (p.ir.fns as unknown as Fn[]).map(f => {
    const r = { name: f.name, values: 0, cold: 0, params: 0, repairParams: 0, missCalls: 0, calls: 0, saves: 0, zeros: 0, reloads: 0 };
    // the block parameters the root pass's SSA repair made: one of whose incoming arguments is a reload, or such a
    // parameter (a fixpoint over the edges)
    const repair = new Set<V>();
    const reload = (v: V) => (v.kind === 'i64.load' || v.kind === 'i32.load') && v.attrs.volatile;
    for (let changed = true; changed; ) {
      changed = false;
      for (const blk of f.blocks)
        for (const e of (blk.values().at(-1) as unknown as { edges?: { block: Blk; args: V[] }[] }).edges ?? [])
          e.args.forEach((a, i) => {
            const q = e.block.params[i];
            if (q && !repair.has(q) && (reload(a) || repair.has(a))) (repair.add(q), (changed = true));
          });
    }
    r.repairParams = repair.size;
    for (const blk of f.blocks) {
      const vs = blk.values();
      r.values += vs.length;
      r.params += blk.params.length;
      if (isCold(blk)) r.cold += vs.length;
      for (const v of vs) {
        if (v.kind === 'call') {
          r.calls++;
          if (MISS.has(names[v.attrs.func as number])) r.missCalls++;
        }
        if ((v.kind === 'i64.store' || v.kind === 'i32.store') && v.attrs.volatile) {
          if (v.args[1].kind === 'i64.const') r.zeros++;
          else r.saves++;
        }
        if ((v.kind === 'i64.load' || v.kind === 'i32.load') && v.attrs.volatile) r.reloads++;
      }
    }
    return r;
  });
  const sum = (k: keyof (typeof rows)[0]) => rows.reduce((n, r) => n + (r[k] as number), 0);
  const cols = ['values', 'cold', 'params', 'repairParams', 'calls', 'missCalls', 'saves', 'zeros', 'reloads'] as const;
  console.log(`${what}${ics ? '' : ' --no-ics'}: ${rows.length} functions`);
  console.log(['function', ...cols].join('\t'));
  console.log(['(all)', ...cols.map(sum)].join('\t'));
  const prog = rows.filter(r => r.name.endsWith('#direct'));
  console.log(['(program #direct)', ...cols.map(k => prog.reduce((n, r) => n + r[k], 0))].join('\t'));
  for (const r of [...rows].sort((a, b) => b.values - a.values).slice(0, top)) console.log([r.name, ...cols.map(k => r[k])].join('\t'));
  // the program's functions: the kinds of the values in cold blocks, and what the reloads and saves are used for
  const hist = new Map<string, number>();
  let reloadsOnlySaved = 0;
  let savesOfReloads = 0;
  const isReload = (v: V) => (v.kind === 'i64.load' || v.kind === 'i32.load') && v.attrs.volatile;
  const isSave = (v: V) => (v.kind === 'i64.store' || v.kind === 'i32.store') && v.attrs.volatile;
  for (const f of p.ir.fns as unknown as Fn[]) {
    if (!f.name.endsWith('#direct')) continue;
    for (const blk of f.blocks) {
      for (const v of blk.values()) {
        if (isCold(blk)) {
          const k = v.kind === 'call' ? `call ${MISS.has(names[v.attrs.func as number]) ? '(miss handler)' : '(other)'}` : isSave(v) ? (v.args[1].kind === 'i64.const' ? 'root zero store' : 'root save') : isReload(v) ? 'root reload' : v.kind;
          hist.set(k, (hist.get(k) ?? 0) + 1);
        }
        if (isReload(v) && (v as unknown as { uses: V[] }).uses.every(u => isSave(u))) reloadsOnlySaved++;
        if (isSave(v) && v.args[1].kind !== 'i64.const' && isReload(v.args[1])) savesOfReloads++;
      }
    }
  }
  console.log(`program #direct: reloads used only by later saves ${reloadsOnlySaved}; saves whose value is a reload ${savesOfReloads}`);
  console.log('cold values by kind (program #direct):');
  for (const [k, n] of [...hist].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${k}\t${n}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
