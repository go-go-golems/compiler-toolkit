// 02-compare-feedback.ts — our ign profiles of the kernels (bench.ts train) against V8's feedback for the same
// programs (trace-repl, 01-v8-feedback.sh): per slot key, the V8 state our recorded kinds imply, and V8's logged state.
//   node --conditions=ctk-source 02-compare-feedback.ts FEEDBACK.json PROFILE.json…
// FEEDBACK.json is trace-repl's eval of 01's cell: rows { kernel, fn, key, slot, text, feedback }.
import { readFileSync } from 'node:fs';
import { readProfile } from '@go-go-golems/ctk-js';
import type { SlotFeedback } from '@go-go-golems/ctk-js';

const [feedbackFile, ...profiles] = process.argv.slice(2);
const rows = (JSON.parse(readFileSync(feedbackFile!, 'utf8')) as { value: { kernel: string; fn: string; slot: number; text: string; feedback: string | null }[] }).value;
const ours = new Map<string, SlotFeedback>();
for (const f of profiles) for (const [key, fp] of Object.entries(readProfile(readFileSync(f, 'utf8')).functions)) for (const [n, s] of Object.entries(fp.slots)) ours.set(`${key}/${n}`, s);

const sub = (ks: string[] | undefined, of: string[]) => (ks ?? []).every(k => of.includes(k));
/** the V8 state our feedback implies (V8's BinaryOperationFeedback, CompareOperationFeedback, IC states) */
function expected(s: SlotFeedback): string {
  const o = s.operands ?? [];
  switch (s.kind) {
    case 'binary':
    case 'unary':
      if (sub(o, ['smi']) && sub(s.results, ['smi'])) return 'BinaryOp:SignedSmall';
      // V8 records SignedSmallInputs for a Div or Mod of Smis whose result is not one; an Add, Sub, Mul, Inc, Dec or
      // Negate that leaves the Smi range takes its double path, which records Number
      if (sub(o, ['smi']) && s.overflow) return /\b(div|mod)\b/.test(s.op) ? 'BinaryOp:SignedSmallInputs' : 'BinaryOp:Number';
      if (sub(o, ['smi', 'heapnumber'])) return 'BinaryOp:Number';
      if (sub(o, ['smi', 'heapnumber', 'oddball'])) return 'BinaryOp:NumberOrOddball';
      if (sub(o, ['string'])) return 'BinaryOp:String';
      if (sub(o, ['bigint'])) return 'BinaryOp:BigInt';
      return 'BinaryOp:Any';
    case 'compare':
      if (sub(o, ['smi'])) return 'CompareOp:SignedSmall';
      if (sub(o, ['smi', 'heapnumber'])) return 'CompareOp:Number';
      if (sub(o, ['smi', 'heapnumber', 'oddball'])) return 'CompareOp:NumberOrOddball';
      if (sub(o, ['string'])) return 'CompareOp:String';
      if (sub(o, ['receiver'])) return 'CompareOp:Receiver';
      return 'CompareOp:Any';
    case 'call':
    case 'construct':
    case 'load':
    case 'store':
    case 'keyed-load':
    case 'keyed-store': {
      if (s.megamorphic) return 'MEGAMORPHIC';
      const n = (s.targets ?? s.receivers ?? []).length;
      // many closures of one function: V8 keeps the feedback cell, which it prints as POLYMORPHIC (CTK-JS-012 §2.4)
      return n === 1 && s.targets?.[0]?.closures !== 'many' ? 'MONOMORPHIC' : n === 0 ? 'UNINITIALIZED' : 'POLYMORPHIC';
    }
    case 'global-load':
      return 'MONOMORPHIC';
    default:
      return '?';
  }
}
// V8's lattices, from least to most general: a state logged before the run ended may be below ours
const ORDER: Record<string, number> = { None: 0, SignedSmall: 1, SignedSmallInputs: 2, Number: 3, NumberOrOddball: 4, String: 3, BigInt: 3, Receiver: 3, Any: 5, UNINITIALIZED: 0, MONOMORPHIC: 1, POLYMORPHIC: 2, MEGAMORPHIC: 3 };
const tally = new Map<string, number>();
const lines: string[] = [];
for (const r of rows) {
  if (!r.feedback) continue;
  const key = `${r.fn}/${r.slot}`;
  const s = ours.get(key);
  const v8 = r.feedback.replace(/^\w+ /, '').replace(/ .*$/, '');
  let verdict: string;
  if (!s) verdict = v8.endsWith('None') || v8 === 'UNINITIALIZED' ? 'both unexecuted' : 'only V8 saw it';
  else {
    const e = expected(s);
    const [ev, vv] = [e.replace(/^\w+:/, ''), v8.replace(/^\w+:/, '')];
    verdict = e === v8 || (e.endsWith(':' + vv)) ? 'agree' : (ORDER[vv] ?? 9) < (ORDER[ev] ?? 9) ? 'V8 logged earlier (below ours)' : 'DIFFER';
    if (verdict !== 'agree') lines.push(`${verdict.padEnd(31)} ${r.kernel.padEnd(9)} ${key.padEnd(26)} ${r.text.padEnd(34)} V8 ${v8.padEnd(28)} ours ${e} (${s.operands?.join('|') ?? ''} -> ${s.results?.join('|') ?? ''}${s.overflow ? ', overflow' : ''}; ${s.count} runs)`);
  }
  tally.set(verdict, (tally.get(verdict) ?? 0) + 1);
}
console.log([...tally].map(([v, n]) => `${v}: ${n}`).join(', '));
console.log(lines.join('\n'));
