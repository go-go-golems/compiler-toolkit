// cli.ts — `ctk-c file.c -o file.wasm`, and a flag for each stage to print instead:
//
//   -E          the preprocessed text            --tokens   the tokens after preprocessing
//   --ast       the syntax tree (JSON)           --typed    the typed tree (JSON, abridged)
//   --wir       the wasm trees, after the passes --wat      the module as text
//   --trace     the module as text, each instruction with the C line it came from
//   --run       run main on apps/wasm's interpreter (the test host: putchar, puts, print_*), print its output and
//               exit with its return value
//
//   -o FILE  -I DIR  -D NAME[=VALUE]  -U NAME  -O0 | -O1 (default)  --goto-all  --check  --stack-size N

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileResolver } from './resolve.ts';
import { compile, preprocessOnly, CError, printTree } from './index.ts';
import type { CompileOptions } from './index.ts';
import { preprocess } from './pp.ts';
import { moduleText } from './wat.ts';
import { run } from './host.ts';
import { typeStr } from './types.ts';

function main(argv: string[]): number {
  const opts: CompileOptions = {};
  const dirs: string[] = [];
  const defines: Record<string, string> = {};
  const undefs: string[] = [];
  let out: string | null = null;
  let mode = 'compile';
  const files: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = (flag: string) => (a.length > flag.length ? a.slice(flag.length) : argv[++i]);
    if (a === '-o') out = argv[++i];
    else if (a.startsWith('-I')) dirs.push(val('-I'));
    else if (a.startsWith('-D')) {
      const d = val('-D');
      const eq = d.indexOf('=');
      if (eq < 0) defines[d] = '1';
      else defines[d.slice(0, eq)] = d.slice(eq + 1);
    } else if (a.startsWith('-U')) undefs.push(val('-U'));
    else if (a === '-O0') opts.opt = 0;
    else if (a === '-O1' || a === '-O2') opts.opt = 1;
    else if (a === '--goto-all') opts.gotoAll = true;
    else if (a === '--check') opts.check = true;
    else if (a === '--stack-size') opts.stackSize = Number(argv[++i]);
    else if (['-E', '--tokens', '--ast', '--typed', '--wir', '--wat', '--trace', '--run'].includes(a)) mode = a.replace(/^-+/, '');
    else if (a === '-h' || a === '--help') {
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n'));
      return 0;
    } else if (a.startsWith('-')) {
      console.error(`ctk-c: unknown option ${a}`);
      return 2;
    } else files.push(a);
  }
  if (files.length !== 1) {
    console.error('usage: ctk-c file.c [-o file.wasm] [-E|--tokens|--ast|--typed|--wir|--wat|--trace|--run] (ctk-c --help)');
    return 2;
  }
  opts.resolve = fileResolver(dirs);
  opts.defines = defines;
  opts.undefs = undefs;
  const path = resolvePath(files[0]);
  const text = readFileSync(path, 'utf8');
  if (mode === 'E') {
    process.stdout.write(preprocessOnly(text, files[0], opts));
    return 0;
  }
  if (mode === 'tokens') {
    for (const t of preprocess(text, files[0], opts).tokens) console.log(`${t.file}:${t.line}:${t.col}\t${t.kind}\t${t.text}`);
    return 0;
  }
  const r = compile(text, files[0], opts);
  for (const w of r.warnings) console.error(w);
  const json = (x: unknown) =>
    JSON.stringify(
      x,
      (k, v) => {
        if (typeof v === 'bigint') return v.toString();
        if (v instanceof Set) return [...v];
        if (k === 'cg' || k === 'hide') return undefined;
        if ((k === 'sym' || k === 'lit') && v && typeof v === 'object') return v.name ?? `str#${v.id}`;
        if (k === 'type' && v && typeof v === 'object' && 'k' in v) return typeStr(v);
        return v;
      },
      2,
    );
  switch (mode) {
    case 'ast':
      console.log(json(r.ast));
      return 0;
    case 'typed':
      console.log(json({ globals: r.unit.globals.map(g => ({ name: g.name, init: g.init })), funcs: r.unit.funcs }));
      return 0;
    case 'wir':
      for (const f of r.out.funcs) console.log(`;; ${f.name}${f.cfg ? ' (basic blocks)' : ''}\n${printTree(f.root)}\n`);
      return 0;
    case 'wat':
    case 'trace':
      console.log(moduleText(r.module, r.funcs, mode === 'trace'));
      return 0;
    case 'run': {
      const res = run(r.bytes);
      process.stdout.write(res.out);
      return res.code & 0xff;
    }
  }
  writeFileSync(out ?? path.replace(/\.c$/, '') + '.wasm', r.bytes);
  return 0;
}


try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  if (e instanceof CError) {
    console.error(e.message);
    process.exitCode = 1;
  } else throw e;
}
