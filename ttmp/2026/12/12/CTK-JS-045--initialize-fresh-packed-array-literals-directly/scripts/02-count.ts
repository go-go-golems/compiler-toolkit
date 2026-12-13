// Same native-costs implementation and opt-in list as JS-044. Keep relevant executed calls and TJS operations.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capture, importProgram, translate, compileWhole, readProfile } from './apps/js/src/index.ts';
import { nativeCalls } from './apps/js/src/native-costs.ts';
import { siteOfValue } from './apps/js/src/stages.ts';
import { optimizeMid } from '@go-go-golems/ctk-mid';

const [pin, rev] = process.argv.slice(2), file = pin+'/react-ssr200.js';
const cap = capture(file);
assert.equal(cap.stdout.trim(), '51078 891038458');
const program = importProgram(cap.listing, readFileSync(file, 'utf8'));
const {module, skipped} = translate(program);
assert.deepEqual(skipped, []);
const ids = new Map([...program.functions.values()].map(f => [f.id, f.key]));
function site(where: string) {
  const at = where.lastIndexOf('@'), id = ids.get(where.slice(0, at));
  return id && at >= 0 && /^\d+$/.test(where.slice(at + 1)) ? id + where.slice(at) : null;
}
const profile = readProfile(readFileSync(pin+'/profile.json', 'utf8'));
const p = compileWhole(module, { profile, ssrExperiments: ['iteration','dispatch','output','scan','strings'] });
assert.deepEqual([...p.rejected], []);
const interesting = /^(?:retryNode#.*@(?:112|121|125|135|145)|flushSubtree#.*@(?:250|254|257|262|269|273|280|283)|exports.createElement#.*@(?:107|111|144|186|201))$/;
const memo = new Map();
const operations = [];
for (const f of p.tjs.fns) {
  if (!['retryNode','flushSubtree','exports.createElement'].includes(f.name)) continue;
  for (const v of f.values()) {
    const where = siteOfValue(v,site,memo);
    if (where && interesting.test(where) && !v.block.name.startsWith('generic'))
      operations.push([where, v.block.name, v.kind, v.attrs.builtin ?? '', v.args.map(x => x.rep)]);
  }
}
optimizeMid(p.ir);
const {calls, bytes, instructions} = nativeCalls(p, cap.stdout, v => siteOfValue(v,site,memo));
const groups = new Map<string, {calls:number, inclusiveIr:number}>();
for (const r of [...calls.values()].flat()) {
  if (!r.site || !interesting.test(r.site) || !r.attrs.calls) continue;
  const k = r.site+' '+r.attrs.target;
  const row = groups.get(k) ?? {calls:0, inclusiveIr:0};
  row.calls += Number(r.attrs.calls);
  row.inclusiveIr += Number(r.attrs.inclusiveIr);
  groups.set(k,row);
}
console.log(JSON.stringify({rev, stdout:cap.stdout.trim(), instructions, bytes, selected:p.ssrSelections,
  calls:Object.fromEntries(groups), operations}, null, 2));
