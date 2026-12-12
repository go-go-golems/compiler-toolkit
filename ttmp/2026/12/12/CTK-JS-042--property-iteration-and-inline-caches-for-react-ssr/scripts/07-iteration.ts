// CTK-JS-042. Same capture as 01, aggregating loop costs as well as misses.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capture, compileWhole, importProgram, translate, readProfile } from '@go-go-golems/ctk-js';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { nativeCalls } from '../../../../../../apps/js/src/native-costs.ts';
import { siteOfValue } from '../../../../../../apps/js/src/stages.ts';

const pin = process.argv[2];
const file = pin + '/react-ssr6.js';
const cap = capture(file);
assert.equal(cap.stdout, readFileSync(pin + '/react-ssr6.expected', 'utf8'));
const program = importProgram(cap.listing, readFileSync(file, 'utf8'));
const { module, skipped } = translate(program);
assert.deepEqual(skipped, []);
const ids = new Map([...program.functions.values()].map(f => [f.id, f.key]));
function site(where: string): string | null {
  const at = where.lastIndexOf('@');
  const key = ids.get(where.slice(0, at));
  return key && at >= 0 && /^\d+$/.test(where.slice(at+1)) ? key + where.slice(at) : null;
}
const loads = new Map();
for (const f of module.fns) for (const v of f.values('get_named')) {
  if (v.loc?.where) loads.set(site(v.loc.where), { key: v.attrs.key, slot: v.attrs.slot });
}
const profile = readProfile(readFileSync(pin + '/react-ssr.json', 'utf8'));
const p = compileWhole(module, { profile, ssrEnumeration: 'separate',
  ssrExperiments: ['indexed', 'dispatch', 'output', 'scan', 'strings'] });
assert.deepEqual([...p.rejected], []);
optimizeMid(p.ir);
const memo = new Map();
const { calls, instructions, bytes } = nativeCalls(p, cap.stdout, v => siteOfValue(v, site, memo) ?? 'unknown@0');
const rows = [...calls.values()].flat().filter(v => Number(v.attrs.calls) > 0);
const totals = new Map<string, {calls: number; inclusiveIr: number}>();
for (const { site, attrs } of rows) {
  const target = String(attrs.target);
  const labels = [];
  if (/^(?:LoadICMiss|SSREnumerate|ForIn.*|JSGetKeyed|CollectGarbage|.*Enumerated.*|.*Iteration.*|.*Own.*|AllocateJSArray|CallFunction)$/.test(target))
    labels.push(target);
  if (target === 'LoadICMiss' && loads.get(site)?.key === 'call') labels.push('miss on .call');
  if (/^(pushStartGenericElement|exports.createElement)#.*@(28|30|36|38|40|48|51|56|59|64|66|107)$/.test(site))
    labels.push(site + ' ' + target);
  for (const label of labels) {
    const t = totals.get(label) ?? { calls: 0, inclusiveIr: 0 };
    t.calls += Number(attrs.calls);
    t.inclusiveIr += Number(attrs.inclusiveIr);
    totals.set(label,t);
  }
}
console.log(JSON.stringify({stdout: cap.stdout.trim(), renders: 6, selected: p.ssrSelections, instructions, bytes,
  driverPeakKiB: process.resourceUsage().maxRSS, binary: rows[0].attrs.binary,
  costs: Object.fromEntries([...totals].sort(([a],[b]) => a.localeCompare(b)))}, null, 2));
