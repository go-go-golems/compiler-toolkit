// Join JS-041's policy with the native trace-repl stage, keeping each PC.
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
const { calls, instructions } = nativeCalls(p, cap.stdout, v => siteOfValue(v, site, memo) ?? 'unknown@0');
const rows = [...calls.values()].flat().filter(v => v.attrs.target === 'LoadICMiss' && Number(v.attrs.calls) > 0);
const data = rows.map(({site, attrs}) => ({site, ...loads.get(site), caller: attrs.caller,
  pc: attrs.pc, calls: Number(attrs.calls), inclusiveIr: Number(attrs.inclusiveIr)}));
data.sort((a,b) => b.calls - a.calls);
console.log(JSON.stringify({stdout: cap.stdout.trim(), renders: 6, selected: p.ssrSelections,
  instructions, binary: rows[0]?.attrs.binary, data}, null, 2));
