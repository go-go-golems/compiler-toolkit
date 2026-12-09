// 02-mixed-status.ts — CTK-JS-002's ten numbers-only programs run mixed (the ign interpreter calling compiled code through
// boundary entries, tier.ts) on each engine, with the collector's options, against node's output.
// Usage (from apps/js): node --conditions=ctk-source 02-mixed-status.ts [--engines mid,wasm,native] [--gc-interval N]
// [--verify-heap] [program…]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Console } from 'node:console';
import { Writable } from 'node:stream';
import { HostRuntime, compileProgram, importProgram, translate } from '../../../../../../apps/js/src/index.ts';
import type { EngineName } from '../../../../../../apps/js/src/index.ts';

const corpus = join(import.meta.dirname, '../../../../../../apps/js/corpus');
const TEN = ['sum', 'fib', 'gcd', 'nested', 'overflow', 'bailouts', 'coverage', 'doubles', 'mixed', 'oddballs'];
const args = process.argv.slice(2);
const take = (flag: string, n: number): string[] | null => {
  const i = args.indexOf(flag);
  return i < 0 ? null : args.splice(i, 1 + n).slice(1);
};
const engines = (take('--engines', 1)?.[0] ?? 'mid,wasm,native').split(',') as EngineName[];
const interval = Number(take('--gc-interval', 1)?.[0] ?? 0);
const verify = take('--verify-heap', 0) ? true : undefined;
for (const name of args.length ? args : TEN) {
  const listing = readFileSync(join(corpus, `${name}.listing`), 'utf8');
  const expected = readFileSync(join(corpus, `${name}.stdout`), 'utf8');
  const source = readFileSync(join(corpus, `${name}.js`), 'utf8');
  let line = name.padEnd(10);
  for (const engine of engines) {
    const { module } = translate(importProgram(listing, source));
    let out = '';
    const sink = new Writable({ write: (chunk, _e, done) => ((out += chunk), done()) });
    const runtime = new HostRuntime(module, Object.create(globalThis, { console: { value: new Console(sink) } }));
    const tier = compileProgram(module, { engine, gc: { interval, verify } });
    runtime.compiled = tier.compiled;
    try {
      runtime.runMain(text => (out += text));
    } catch (e) {
      out += `\n<error ${String((e as Error).message).split('\n')[0]}>`;
    } finally {
      tier.close();
    }
    const aborts = [...tier.stats.aborts].map(([k, n]) => `${n}× ${k}`).join('; ');
    line += ` ${engine}:${out === expected ? 'ok' : 'FAIL'}(generic calls ${tier.stats.genericCalls}${aborts ? `, aborts: ${aborts}` : ''})`;
  }
  console.log(line);
}
