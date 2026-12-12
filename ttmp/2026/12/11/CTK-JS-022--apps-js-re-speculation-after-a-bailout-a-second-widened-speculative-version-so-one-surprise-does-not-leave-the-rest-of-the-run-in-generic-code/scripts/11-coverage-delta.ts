// 11-coverage-delta.ts — CTK-JS-022: the corpus inventories (test/generic.ts COVERAGE, COVERAGE_SHARES, tjs.test.ts's
// and generic-tjs.test.ts's counts) with and without corpus/respeculate.js, and that program's own share, so that the
// new expectations are the old ones plus exactly that program. From apps/js:
//   batch node --conditions=ctk-source TICKET/scripts/11-coverage-delta.ts
import { readdirSync, readFileSync } from 'node:fs';
import { importProgram, lowerProgram, speculate, translate } from '@go-go-golems/ctk-js';
const dir = new URL('../../../../../../apps/js/corpus/', import.meta.url);
const names = readdirSync(dir).filter(f => f.endsWith('.js')).sort();
const text = (n: string, ext: string) => readFileSync(new URL(n.replace(/\.js$/, ext), dir), "utf8");
const one = (n: string) => {
  const load = () => translate(importProgram(text(n, '.listing'), text(n, '.js'))).module;
  const module = load();
  const p = lowerProgram(module);
  const c = { functions: 0, int32: 0, generic: 0, tjs: speculate(load()).tjs.fns.length };
  for (const f of module.fns) { c.functions++; const x = p.functions.get(f.name); if (x?.int32) c.int32++; if (x) c.generic++; }
  return c;
};
const all = new Map(names.map(n => [n, one(n)]));
const sum = (ns: string[]) => ns.reduce((a, n) => { const c = all.get(n)!; return { functions: a.functions + c.functions, int32: a.int32 + c.int32, generic: a.generic + c.generic, tjs: a.tjs + c.tjs }; }, { functions: 0, int32: 0, generic: 0, tjs: 0 });
const without = names.filter(n => n !== 'respeculate.js');
const shares = (ns: string[]) => [0, 1, 2].map(k => sum(ns.filter((_, i) => i % 3 === k)));
console.log('respeculate.js', all.get('respeculate.js'));
console.log('without', sum(without), shares(without));
console.log('with   ', sum(names), shares(names));
