// 53-func-diff.ts — compile one program with two sets of ctk-c options and list the functions whose text differs (with
// their sizes), or print one function's text from both builds. For finding what a pass changed in a large program
// (CTK-011 P5: the `reassoc` rules and SQLite).
//
//   node --conditions=ctk-source --stack-size=4000 53-func-diff.ts --a JSON --b JSON [--show NAME] [-I D] [-D N=V]
//        FILE.c…
//
// JSON is a partial CompileOptions, e.g. '{}' and '{"passes":{"reassoc":false}}'. Output goes to stdout; with --out DIR
// both builds' texts of the differing functions are written there as NAME.a.wat and NAME.b.wat.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileProgram, decodeSource } from '../../../../../../apps/c/src/index.ts';
import type { CompileOptions } from '../../../../../../apps/c/src/index.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { funcText } from '../../../../../../apps/c/src/wat.ts';

const opts = process.argv.slice(2);
let a: Partial<CompileOptions> = {};
let b: Partial<CompileOptions> = {};
let show: string | null = null;
let out: string | null = null;
const include: string[] = [];
const defines: Record<string, string> = {};
const files: string[] = [];
for (let i = 0; i < opts.length; i++) {
  const x = opts[i];
  if (x === '--a') a = JSON.parse(opts[++i]);
  else if (x === '--b') b = JSON.parse(opts[++i]);
  else if (x === '--show') show = opts[++i];
  else if (x === '--out') out = opts[++i];
  else if (x === '-I') include.push(opts[++i]);
  else if (x.startsWith('-I')) include.push(x.slice(2));
  else if (x.startsWith('-D')) {
    const d = x.slice(2);
    const eq = d.indexOf('=');
    defines[eq < 0 ? d : d.slice(0, eq)] = eq < 0 ? '1' : d.slice(eq + 1);
  } else files.push(x);
}
const sources = files.map(f => ({ path: f, text: decodeSource(readFileSync(f)) }));
const texts = (o: Partial<CompileOptions>): Map<string, string> => {
  const r = compileProgram(sources, { resolve: fileResolver(include, { hosted: true }), libc: libcSources(), defines, ...o });
  const nImp = r.module.imports.filter(i => i.desc.kind === 'func').length;
  const m = new Map<string, string>();
  // the function's text without its index comment (indices shift when one build has more functions)
  r.funcs.forEach((f, j) => m.set(r.module.names.get(nImp + j) ?? `f${nImp + j}`, funcText(r.module, nImp + j, f, false).replace(/\(;\d+;\)/g, '').replace(/call \d+/g, 'call')));
  return m;
};
const ta = texts(a);
const tb = texts(b);
if (show) {
  console.log(`;; ---- a: ${JSON.stringify(a)}\n${ta.get(show) ?? '(absent)'}\n;; ---- b: ${JSON.stringify(b)}\n${tb.get(show) ?? '(absent)'}`);
} else {
  const diff = [...new Set([...ta.keys(), ...tb.keys()])].filter(n => ta.get(n) !== tb.get(n));
  console.log(`${diff.length} functions differ`);
  for (const n of diff) console.log(`${String(ta.get(n)?.split('\n').length ?? 0).padStart(6)} ${String(tb.get(n)?.split('\n').length ?? 0).padStart(6)}  ${n}`);
  if (out) {
    mkdirSync(out, { recursive: true });
    for (const n of diff) {
      writeFileSync(join(out, `${n}.a.wat`), ta.get(n) ?? '');
      writeFileSync(join(out, `${n}.b.wat`), tb.get(n) ?? '');
    }
  }
}
