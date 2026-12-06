// cli.ts — the Typed compiler on the command line.
//
//   npm run typed -- <project dir | file.typed> [options]
//
//   -p, --pipeline NAME   r0 (default: the project's pipeline), O1, O2, speed, …; --pipelines lists them
//   --ir                  print the program after the front end (r0) and after the pipeline
//   --stages              print the program after each pass that changed it
//   --rv32                print the selected machine IR (virtual registers)
//   --listing             print the image's assembly
//   -o, --out FILE        write the image: FILE (the code) and FILE.json (entries and signatures)
//   --run FN ARGS…        run FN on the image and in the evaluator (i32 arguments; f32 as 1.5f)
//   --check               every function: the image agrees with the evaluator on 40 cases
//
// Errors in the program print as `file:line:col: message` and exit with status 1.

import { writeFileSync } from 'node:fs';
import { readProject, CompileError } from './project.ts';
import { compiler } from './compiler.ts';
import { PIPELINES } from './passes/pipelines.ts';
import { evaluate } from './eval.ts';
import { runImage, type Rv32Image } from './backend/index.ts';
import { imageAgrees } from './check.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import { formatF32, toBits } from './f32.ts';
import { metaOf, type TypedModule } from './ir.ts';

function main(argv: string[]): number {
  const opts: Record<string, string | boolean> = {};
  let path: string | undefined;
  let run: string[] | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-p' || a === '--pipeline') opts.pipeline = argv[++i];
    else if (a === '-o' || a === '--out') opts.out = argv[++i];
    else if (a === '--run') {
      run = argv.slice(i + 1);
      break;
    } else if (a.startsWith('--')) opts[a.slice(2)] = true;
    else path = a;
  }
  if (opts.pipelines) {
    for (const [k, v] of Object.entries(PIPELINES)) console.log(`${k.padEnd(10)} ${v.join(' ') || '(no passes)'}`);
    return 0;
  }
  if (!path) {
    console.error('usage: typed <project dir | file.typed> [-p pipeline] [--ir] [--stages] [--rv32] [--listing] [-o file] [--check] [--run fn args…]');
    return 2;
  }
  const project = readProject(path);
  const pipeline = String(opts.pipeline ?? project.meta.pipeline ?? 'r0');
  const build = compiler(project, PIPELINES[pipeline] ? pipeline : 'r0');
  try {
    build.get('r0');
  } catch (e) {
    if (e instanceof CompileError) {
      console.error(e.message);
      return 1;
    }
    throw e;
  }
  const opt = build.get('optimized') as { module: TypedModule; steps: { pass: string; changed: boolean; text?: string }[] };
  if (opts.ir) console.log(`;; ${project.id} at r0\n${build.get('r0')}\n`);
  if (opts.stages)
    for (const s of opt.steps) console.log(`;; after ${s.pass}${s.changed ? '' : ' (no change)'}\n${s.text ?? ''}`);
  if (opts.ir) console.log(`;; ${project.id} after ${pipeline}\n${opt.module}\n`);
  if (opts.rv32) console.log(String(tk.std.asm(build.get('rv32') as any)));
  const img = build.get('image') as Rv32Image;
  if (opts.listing) console.log(build.get('listing'));
  if (typeof opts.out === 'string') {
    writeFileSync(opts.out, img.code);
    writeFileSync(opts.out + '.json', JSON.stringify({ program: img.program, entries: img.entries, fns: img.fns }, null, 2) + '\n');
    console.error(`wrote ${opts.out} (${img.code.length} bytes) and ${opts.out}.json`);
  }
  if (opts.check) {
    const r = imageAgrees(opt.module, img);
    console.log(`check (${pipeline}): ${r.agree} agree, ${r.inconclusive} inconclusive, ${r.failures.length} failures of ${r.cases}`);
    for (const f of r.failures) console.log('  ' + f);
    if (r.failures.length) return 1;
  }
  if (run) {
    const [fn, ...rest] = run;
    const f = opt.module.fn(fn);
    const params = metaOf(f).sig.params;
    const args = rest.map((x, i) => (params[i] === 'f32' ? toBits(parseFloat(x)) : parseInt(x, 10) | 0));
    const show = (r: ReturnType<typeof evaluate>) =>
      r.trap
        ? `trap (${r.trap})`
        : Array.isArray(r.result)
          ? `(${r.result.join(', ')})`
          : metaOf(f).sig.result === 'f32'
            ? formatF32(r.result as number)
            : String(r.result);
    const mem = new Uint8Array(1024);
    const e = evaluate(opt.module, fn, args, mem);
    const g = runImage(img, fn, args, mem, { limit: 1e9 });
    console.log(`evaluator: ${show(e)}  (${e.steps} statements)`);
    console.log(`image:     ${show(g)}  (${g.steps} instructions)`);
  }
  if (!opts.ir && !opts.stages && !opts.rv32 && !opts.listing && !opts.out && !opts.check && !run)
    console.log(
      `${project.id}: ${opt.module.fns.length} functions, pipeline ${pipeline}, image ${img.code.length} bytes`,
    );
  return 0;
}

process.exitCode = main(process.argv.slice(2));
