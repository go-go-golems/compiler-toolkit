import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capture, compileWhole, importProgram, translate, readProfile } from '@go-go-golems/ctk-js';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { nativeCalls } from '../../../../../../apps/js/src/native-costs.ts';
import { siteOfValue } from '../../../../../../apps/js/src/stages.ts';

const [pin, variant] = process.argv.slice(2);
const file = pin + '/react-ssr6.js';
const cap = capture(file);
assert.equal(cap.stdout, readFileSync(pin + '/react-ssr6.expected', 'utf8'));
const { module, skipped } = translate(importProgram(cap.listing, readFileSync(file, 'utf8')));
assert.deepEqual(skipped, []);
const profile = readProfile(readFileSync(pin+'/react-ssr.json','utf8'));
const p = compileWhole(module, {profile, ssrEnumeration:'separate',
  ssrExperiments:['indexed','dispatch','output','scan', ...(variant === 'combined' ? [] : ['strings'] as const)]});
assert.deepEqual([...p.rejected], []);
const f = p.tjs.fn('renderElement');
const offsets = f.values('generic_compare').map(v=> v.loc?.where).filter(s=> s && +s.split('@')[1]>=1231 && +s.split('@')[1]<=1374);
assert.equal(offsets.length,21);
optimizeMid(p.ir);
const memo = new Map();
const { calls, instructions, bytes } = nativeCalls(p, cap.stdout, v =>
  siteOfValue(v, s=> s.startsWith('renderElement@') ? s : null, memo));
const rows = calls.get('renderElement')!.filter(op=> op.attrs.target==='GenericStrictEqual' && op.attrs.caller==='renderElement#direct' && offsets.includes(op.site!));
assert.equal(new Set(rows.map(r=> r.site)).size, offsets.length);
console.log(JSON.stringify({variant,selected:p.ssrSelections,instructions,bytes,stdout:cap.stdout.trim(),
  switchCalls:rows.reduce((n,r)=>n+Number(r.attrs.calls),0),
  sites:rows.map(r=>[r.site,r.attrs.pc,r.attrs.calls,r.attrs.inclusiveIr])},null,2));
