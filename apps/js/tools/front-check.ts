// front-check.ts — the corpus through our own front end (CTK-JS-019 design-doc/01 §4): each program of corpus/ compiled
// from its source by src/front, run on ign's interpreter and compiled whole on native code, against what node printed
// (corpus/<name>.stdout). Output is compared, never bytecode.
//
//   node --conditions=ctk-source tools/front-check.ts [item…] [--jobs N] [--records FILE] [--work DIR]
//   node --conditions=ctk-source tools/front-check.ts --list-items
//
// Items are `<program>/ign` and `<program>/native` (record keys `ign`, `native`); none given: all of them.
// $GATED_ITEMS names a file of items (the gate's contract), $GATED_RESULTS the records file. `--jobs N` runs the items
// in N processes of this script. It exits 0 when every item ran to a verdict, whatever the verdicts: the records carry
// them; a summary goes to stderr.

import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HostRuntime, NO_NATIVE, compileWhole, isInternal, runWhole, translate } from '../src/index.ts';
import { compileSource } from '../src/front/generate.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CORPUS = join(ROOT, 'corpus');
export const ENGINES = ['ign', 'native'] as const;
type Engine = (typeof ENGINES)[number];

export const programs = (): string[] => readdirSync(CORPUS).filter(f => f.endsWith('.js')).map(f => f.slice(0, -3)).sort();
const allItems = (): string[] => programs().flatMap(p => ENGINES.map(e => `${p}/${e}`));

interface Outcome {
  outcome: 'pass' | 'fail' | 'error';
  why?: string;
  ms: number;
}

/** the first line where two outputs differ */
function firstDifference(got: string, want: string): string {
  const a = got.split('\n'), b = want.split('\n');
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if (a[i] !== b[i]) return `line ${i + 1}: printed ${JSON.stringify((a[i] ?? '<nothing>').slice(0, 160))}, node ${JSON.stringify((b[i] ?? '<nothing>').slice(0, 160))}`;
  return 'the same lines';
}

/** one program on one engine */
export function checkOne(name: string, engine: Engine): Outcome {
  const t0 = Date.now();
  const done = (outcome: Outcome['outcome'], why?: string): Outcome => ({ outcome, why, ms: Date.now() - t0 });
  try {
    const source = readFileSync(join(CORPUS, `${name}.js`), 'utf8');
    const want = readFileSync(join(CORPUS, `${name}.stdout`), 'utf8');
    const { program, refused } = compileSource(source);
    const { module, skipped } = translate(program);
    const left = [...refused.map(r => `${r.fn}: ${r.error.message}`), ...skipped.map(s => s.error.message)];
    let out = '';
    if (engine === 'ign') {
      const rt = new HostRuntime(module);
      // the program's console writes to process.stdout: kept here instead
      const write = process.stdout.write;
      process.stdout.write = ((chunk: unknown) => ((out += String(chunk)), true)) as typeof process.stdout.write;
      try {
        rt.runMain(text => (out += text));
      } catch (e) {
        if (!isInternal(e)) throw e;
        return done('fail', `the interpreter stopped: ${String(e).split('\n')[0]}${left.length ? `; left out: ${left[0]}` : ''}`);
      } finally {
        process.stdout.write = write;
      }
    } else {
      if (NO_NATIVE) return done('error', `no native engine here: ${NO_NATIVE}`);
      const p = compileWhole(module);
      const r = runWhole(p, 'native');
      out = r.stdout;
      if (r.code !== 0 && out === want) return done('fail', `exit ${r.code}: ${r.stderr.split('\n')[0]}`);
    }
    // what node wrote went out as UTF-8: a lone surrogate became U+FFFD
    out = new TextDecoder().decode(new TextEncoder().encode(out));
    if (out === want) return done('pass');
    return done('fail', `${firstDifference(out, want)}${left.length ? `; left out: ${left[0]}` : ''}`);
  } catch (e) {
    return done('error', String((e as Error)?.stack ?? e).split('\n').slice(0, 2).join(' | '));
  }
}

async function main(args: string[]): Promise<void> {
  if (args.includes('--list-items')) {
    process.stdout.write(allItems().join('\n') + '\n');
    return;
  }
  const opt = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const named = args.filter((a, i) => !a.startsWith('--') && !['--jobs', '--records', '--work'].includes(args[i - 1]));
  const gated = process.env['GATED_ITEMS'];
  let items = gated && existsSync(gated) ? readFileSync(gated, 'utf8').split('\n').filter(Boolean) : named.length ? named : allItems();
  // a program name alone stands for both engines
  items = items.flatMap(i => (i.includes('/') ? [i] : ENGINES.map(e => `${i}/${e}`)));
  const records = opt('--records') ?? process.env['GATED_RESULTS'];
  const jobs = Math.max(1, Number(opt('--jobs') ?? 1));
  const results = new Map<string, Outcome>();
  if (jobs > 1 && items.length > 1) {
    const work = opt('--work') ?? join(ROOT, '.front-check');
    mkdirSync(work, { recursive: true });
    const shares = Array.from({ length: Math.min(jobs, items.length) }, (_, k) => items.filter((_, i) => i % jobs === k));
    await Promise.all(
      shares.map(
        (share, k) =>
          new Promise<void>((resolve, reject) => {
            const list = join(work, `items-${k}`);
            const out = join(work, `records-${k}`);
            writeFileSync(list, share.join('\n') + '\n');
            writeFileSync(out, '');
            const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), '--records', out], { env: { ...process.env, GATED_ITEMS: list, GATED_RESULTS: '' }, stdio: ['ignore', 'inherit', 'inherit'] });
            child.on('exit', code => {
              if (code !== 0) return reject(new Error(`a job exited ${code}`));
              for (const line of readFileSync(out, 'utf8').split('\n').filter(Boolean)) {
                const r = JSON.parse(line);
                results.set(r.item, { outcome: r.outcome, why: r.error, ms: r.ms });
                if (records) appendFileSync(records, line + '\n');
              }
              resolve();
            });
          }),
      ),
    );
  } else {
    for (const item of items) {
      const [name, engine] = item.split('/') as [string, Engine];
      const r = checkOne(name, engine);
      results.set(item, r);
      process.stderr.write(`${r.outcome.padEnd(5)} ${item}${r.why ? `: ${r.why}` : ''} (${r.ms} ms)\n`);
      if (records) appendFileSync(records, JSON.stringify({ schema: 'ctk-records/2', item, key: engine, outcome: r.outcome, ms: r.ms, ...(r.why ? { error: r.why } : {}) }) + '\n');
    }
  }
  if (jobs > 1) for (const [item, r] of results) process.stderr.write(`${r.outcome.padEnd(5)} ${item}${r.why ? `: ${r.why}` : ''} (${r.ms} ms)\n`);
  for (const e of ENGINES) {
    const rs = [...results].filter(([i]) => i.endsWith(`/${e}`));
    if (rs.length) process.stderr.write(`${e}: ${rs.filter(([, r]) => r.outcome === 'pass').length} of ${rs.length} pass\n`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
