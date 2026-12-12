// cli.ts — `npm run qjs -- …` (CTK-JS-020 design-doc/01 §9.3):
//
//   fetch                                  the pinned QuickJS downloaded, checked and patched ($CTK_THIRD_PARTY)
//   build [FILE.js] [--engine interp|spec] [--only F,G]
//                                          QuickJS on ctk-c as a native shared object (cached; build.ts); with a
//                                          file, the program built: an image and a stub per function in the subset
//                                          (--only: those functions), specialized with --engine spec; prints its
//                                          report (per function: stub or why not, specialized or why not, nodes)
//   run FILE.js [--engine interp|spec] [--bytecode] [--only F,G] [--stats] [--check FILE.stdout]
//                                          run a script natively: interp runs the source (--bytecode: compiled by
//                                          QuickJS first, then run from its bytecode), spec builds the program
//                                          specialized and runs it (--stats: how many functions were bound to
//                                          compiled code, on stderr); --check: stdout must equal the file's bytes
//   bytecode FILE.js [FUNCTION]            QuickJS's bytecode of the script, read back in a fresh runtime: per
//                                          function the instructions with their stack depth, catch position, leaders
//   walk-check FILE.js…                    the depth walk (bytecode.ts) against QuickJS's stack_size, every function
//   --work DIR                             where the files of the native runs go (default apps/qjs/out/cli)

import { readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { APP, buildProgram, buildQuickJS, checkWalks, compileJS, disassemble, dumpBytecode, fetchQuickJS, opcodeTable, quickjsProject, runQjs } from './index.ts';
import type { ProgramBuild } from './index.ts';

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const valued = new Set(['--engine', '--check', '--work', '--only']);
const positional = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
const work = resolve(opt('--work') ?? join(APP, 'out', 'cli'));
const log = (s: string) => process.stderr.write(s + '\n');
const cmd = positional.shift();

function main(): number {
  switch (cmd) {
    case 'fetch':
      console.log(fetchQuickJS({ log }));
      return 0;
    case 'build': {
      if (!positional[0]) {
        console.log(buildQuickJS({ log }).so);
        return 0;
      }
      const pb = program(positional[0]);
      console.log(pb.so);
      printReport(pb);
      return 0;
    }
    case 'run': {
      const file = positional[0];
      if (!file) throw new Error('run FILE.js');
      const engine = opt('--engine') ?? 'interp';
      if (engine !== 'interp' && engine !== 'spec') throw new Error(`engine ${engine}: interp or spec`);
      const b = buildQuickJS({ log });
      let r;
      if (engine === 'spec') {
        const pb = program(file);
        r = runQjs(pb, [], { dir: work, env: args.includes('--stats') ? ['CTK_QJS_STATS=1'] : [] });
      } else if (args.includes('--bytecode')) {
        const c = compileJS(b, readFileSync(file, 'utf8'), work, basename(file, '.js'));
        if ('error' in c) {
          log(`uncaught ${c.error}`);
          return 1;
        }
        r = runQjs(b, ['--run-bytecode', `${basename(file, '.js')}.bin`], { dir: work });
      } else r = runQjs(b, [basename(file)], { dir: dirname(resolve(file)) });
      process.stdout.write(r.stdout);
      process.stderr.write(r.stderr);
      const check = opt('--check');
      if (check) {
        const ok = r.stdout === readFileSync(check, 'latin1');
        log(ok ? `check: stdout equals ${check}` : `check: stdout differs from ${check}`);
        if (!ok) return 1;
      }
      return r.code;
    }
    case 'bytecode':
    case 'walk-check': {
      const b = buildQuickJS({ log });
      const ops = opcodeTable(quickjsProject().src);
      let bad = 0;
      for (const file of cmd === 'bytecode' ? positional.slice(0, 1) : positional) {
        const c = compileJS(b, readFileSync(file, 'utf8'), work);
        if ('error' in c) {
          log(`${file}: does not compile: ${c.error}`);
          bad++;
          continue;
        }
        const fns = dumpBytecode(b, c.bytecode, work);
        if (cmd === 'bytecode') {
          for (const f of fns) if (!positional[1] || f.name === positional[1]) console.log(disassemble(f, ops) + '\n');
          continue;
        }
        const wrong = checkWalks(fns, ops);
        bad += wrong.length ? 1 : 0;
        console.log(`${file}: ${fns.length} functions, ${wrong.length ? wrong.map(w => `${w.fn.name}#${w.fn.id}: ${w.error}`).join('; ') : 'every walk agrees with stack_size'}`);
      }
      return bad ? 1 : 0;
    }
    default:
      log('usage: qjs fetch | build | run FILE.js [--bytecode] [--check F] | bytecode FILE.js [FN] | walk-check FILE.js… [--work DIR]');
      return 2;
  }
}

/** the program in FILE built for --engine (spec by default when building a file) */
function program(file: string): ProgramBuild {
  const name = basename(file, '.js').replace(/[^\w]/g, '_');
  return buildProgram(readFileSync(file, 'utf8'), name, { work, specialize: (opt('--engine') ?? 'spec') === 'spec', only: opt('--only')?.split(','), log });
}

function printReport(pb: ProgramBuild): void {
  const t = pb.times;
  log(`ctk-c ${t.ctkcMs} ms (to the end of the specializer ${t.toSpecializedMs ?? '?'} ms), native ${t.nativeMs} ms, ${pb.values} mid values`);
  for (const f of pb.functions) {
    const what = f.why !== null ? `interpreted: ${f.why}` : f.specialized ? `specialized: ${f.nodes} nodes, ${f.keys} key values, ${f.materialized} calls with the stack materialized` : f.refused ? `stub not specialized: ${f.refused}` : 'stub (not specialized: --engine interp)';
    log(`  #${f.id} ${f.name || '<anonymous>'}: ${what}`);
  }
}

process.exitCode = main();
