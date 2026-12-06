// 28-cfg-funcs.ts — which functions ctk-c compiles in its basic-block (goto) scheme (CTK-014): sema marks a function
// `needsCfg` when it contains a goto or a switch with case labels below its top level; functions with setjmp join
// them in codegen. One C file at a time, freestanding (ctk-c's C library headers on the include path), -O0 (the
// scheme does not depend on the passes).
//   node --conditions=ctk-source --stack-size=4000 28-cfg-funcs.ts FILE.c [-I DIR]… [-D NAME[=VALUE]]…
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const { compile } = await import(join(repo, 'apps/c/src/index.ts'));
const { fileResolver, LIBC_INCLUDE, INCLUDE_DIR } = await import(join(repo, 'apps/c/src/resolve.ts'));
const argv = process.argv.slice(2);
const inc: string[] = [], defines: Record<string, string> = {};
let file = '';
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]!;
  if (a === '-I') inc.push(argv[++i]!);
  else if (a.startsWith('-I')) inc.push(a.slice(2));
  else if (a === '-D' || a.startsWith('-D')) {
    const d = a === '-D' ? argv[++i]! : a.slice(2);
    const eq = d.indexOf('=');
    defines[eq < 0 ? d : d.slice(0, eq)] = eq < 0 ? '1' : d.slice(eq + 1);
  } else file = a;
}
const r = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([dirname(file), ...inc, LIBC_INCLUDE, INCLUDE_DIR]), defines, opt: 0 });
const fns = r.unit.funcs as { sym: { name: string }; needsCfg: boolean }[];
const cfg = fns.filter(f => f.needsCfg).map(f => f.sym.name);
console.log(JSON.stringify({ file, functions: fns.length, basicBlockScheme: cfg }));
