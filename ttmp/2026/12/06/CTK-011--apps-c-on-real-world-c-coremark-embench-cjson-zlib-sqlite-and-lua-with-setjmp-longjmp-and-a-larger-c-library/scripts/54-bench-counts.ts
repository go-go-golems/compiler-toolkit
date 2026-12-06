// 54-bench-counts.ts — static counts of ctk-c's 13 benchmark modules (apps/wasm/bench/src): bytes, wasm
// instructions, loads and stores, and how many of those carry an offset of 1024 or more (a global's address folded
// into the access). Counted, not timed. Run it in two trees (before and after a change to the optimizer) and compare
// the JSON. (CTK-011 P5: the offset-fold fix in opt.ts.)
//
//   node --conditions=ctk-source --stack-size=4000 54-bench-counts.ts REPO > counts.json
//   node 54-bench-counts.ts --diff A.json B.json

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

interface Count {
  bytes: number;
  instrs: number;
  mem: number;
  bigOffset: number;
}

const argv = process.argv.slice(2);
if (argv[0] === '--diff') {
  const a = JSON.parse(readFileSync(argv[1], 'utf8')) as Record<string, Count>;
  const b = JSON.parse(readFileSync(argv[2], 'utf8')) as Record<string, Count>;
  console.log('benchmark       bytes            instrs           loads+stores   offset>=1024');
  const cell = (x: number, y: number) => `${x}→${y}${x === y ? '' : ` (${y - x > 0 ? '+' : ''}${y - x})`}`.padEnd(17);
  for (const k of Object.keys(a)) console.log(`${k.padEnd(15)} ${cell(a[k].bytes, b[k].bytes)}${cell(a[k].instrs, b[k].instrs)}${cell(a[k].mem, b[k].mem).slice(0, 15)}${cell(a[k].bigOffset, b[k].bigOffset)}`);
} else {
  const repo = resolve(argv[0] ?? '.');
  const { compile } = (await import(pathToFileURL(join(repo, 'apps/c/src/index.ts')).href)) as typeof import('../../../../../../apps/c/src/index.ts');
  const { fileResolver } = (await import(pathToFileURL(join(repo, 'apps/c/src/resolve.ts')).href)) as typeof import('../../../../../../apps/c/src/resolve.ts');
  const { benchmarks } = (await import(pathToFileURL(join(repo, 'apps/wasm/bench/benchmarks.ts')).href)) as typeof import('../../../../../../apps/wasm/bench/benchmarks.ts');
  const out: Record<string, Count> = {};
  for (const b of benchmarks) {
    const file = join(repo, 'apps/wasm/bench/src', `${b.name}.c`);
    const r = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]) });
    const c: Count = { bytes: r.bytes.length, instrs: 0, mem: 0, bigOffset: 0 };
    for (const f of r.module.codes)
      for (const i of f.body) {
        c.instrs++;
        if (/\.(load|store)/.test(i.op)) {
          c.mem++;
          if ((i.offset ?? 0) >= 1024) c.bigOffset++;
        }
      }
    out[b.name] = c;
  }
  console.log(JSON.stringify(out, null, 1));
}
