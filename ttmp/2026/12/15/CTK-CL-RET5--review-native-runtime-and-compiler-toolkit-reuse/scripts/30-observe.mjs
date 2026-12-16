// Run before importing any compiler. The same source loader used by CTK-046
// observes the private root plans here. No production hooks or APIs required.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const batches = [];
const marker = Symbol.for('CTK-CL-RET5.root-plans');
globalThis[marker] = (fn, plans, assignment) => {
  batches.push({ fn: fn.name, groups: plans.map(([, keep]) => keep), assignment });
};
registerHooks({
  load(url, context, next) {
    const mod = next(url, context);
    if (!url.endsWith('/packages/mid/src/opt/gcroots.ts')) return mod;
    const source = String(mod.source);
    const anchor = 'const base = reserve(fn, words, rs, overflowFn);';
    assert.equal(source.split(anchor).length, 2);
    return { ...mod, source: source.replace(anchor,
      `globalThis[Symbol.for('CTK-CL-RET5.root-plans')](fn, plans, home);\n    ` + anchor)
      + '\nexport const trialHomes = groups => homeWords(groups.map(g => [null, g]));\n' };
  },
});

export function collect(action) {
  batches.length = 0;
  const result = action();
  return { result, batches: batches.splice(0) };
}
