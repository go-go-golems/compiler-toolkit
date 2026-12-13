// cli.ts — the rtq commands of `npm run js -- rtq …` (the rtq document §8):
//
//   rtq check [FILE.rtq…]                       check the files: the first error with its position, or a summary
//   rtq mid [FILE.rtq…] [--fn NAME] [-O] [--tagging i32|i64]   the mid of every builtin, or of one
//
// With no files, the runtime's own (apps/js/runtime/); files given are checked with base.rtq, the object model, unless
// base.rtq is among them.

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { RtqError } from './ast.ts';
import { check } from './bindings.ts';
import { TAGGING, TAGGINGS } from './representation.ts';
import { RuntimeModule } from './module.ts';
import { lower } from './lower.ts';
import { RUNTIME_DIR, runtimeSources } from './sources.ts';
import { parse } from './syntax.ts';

/** run one rtq command; its exit status */
export function rtqMain(argv: string[]): number {
  const [cmd, ...rest] = argv;
  const value = (name: string): string | undefined => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
  const files = rest.filter((a, i) => a.endsWith('.rtq') && rest[i - 1] !== '--fn');
  const sources = files.length
    ? [...(files.some(f => basename(f) === 'base.rtq') ? [] : [{ file: 'base.rtq', source: readFileSync(`${RUNTIME_DIR}base.rtq`, 'utf8') }]), ...files.map(f => ({ file: f, source: readFileSync(f, 'utf8') }))]
    : runtimeSources();
  if (cmd !== 'check' && cmd !== 'mid') {
    console.error('usage: js rtq check|mid [FILE.rtq…] [--fn NAME] [-O] [--tagging i32|i64]  (see src/rtq/cli.ts)');
    return 2;
  }
  try {
    const checked = check(sources.map(s => parse(s.file, s.source)));
    const callables = [...checked.callables.values()];
    if (cmd === 'check') {
      const count = (k: string) => callables.filter(c => c.kind === k).length;
      console.log(`ok: ${sources.map(s => s.file).join(', ')}: ${checked.classes.size} classes, ${count('builtin')} builtins, ${count('macro')} macros, ${count('extern')} extern macros`);
      return 0;
    }
    const tagging = TAGGINGS[(value('--tagging') ?? TAGGING.name) as keyof typeof TAGGINGS];
    if (!tagging) throw new Error(`--tagging is i32 or i64`);
    const m = new RuntimeModule(tagging);
    const names = lower(checked, m);
    const { ir } = m.finish();
    ir.apply(tk.std.verifySSA);
    if (rest.includes('-O')) optimizeMid(ir);
    const only = value('--fn');
    if (only && !names.includes(only)) throw new Error(`no builtin ${only} (builtins: ${names.join(', ')})`);
    for (const f of ir.fns) if (!only || f.name === only) f.print();
    return 0;
  } catch (e) {
    if (e instanceof RtqError) {
      console.error(e.message);
      return 1;
    }
    throw e;
  }
}
