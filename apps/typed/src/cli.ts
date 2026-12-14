// cli.ts — the Typed compiler on the command line.
//
//   npm run typed -- <project dir | file.typed> [options]
//
//   -p, --pipeline NAME   r0 (default: the project's pipeline), O1, O2, speed, …, or passes: cfg,fold,dce
//   --pipelines           list the pipelines; --passes lists the passes
//   --tape                print the front end's tape: each function's stack code
//   --ir                  print the program after the front end (r0) and after the pipeline
//   --stages              print the program after each pass that changed it
//   --ssa                 print the single-assignment view of the optimized program (phis, definitions, reads)
//   --rv32                print the selected machine IR (virtual registers)
//   --regs                print the register allocation (each local's and temporary's location and interval)
//   --fn NAME             print only function NAME (with --ir, --stages, --ssa, --rv32, --regs, --listing)
//   --listing             print the image's assembly
//   -o, --out FILE        write the image: FILE (the code) and FILE.json (entries and signatures)
//   --run FN ARGS…        run FN on the image and in the evaluator (i32 arguments, f32 as 1.5, buffers as [1,2,3])
//   --check               every function on 40 cases: the program agrees with r0 (the evaluator), and the image
//                         agrees with the evaluator
//
// Errors in the program print as `file:line:col: message` and exit with status 1.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { CompileError, frontEnd } from './project.ts';
import { readProject } from './read-project.ts';
import { compiler } from './compiler.ts';
import { PASSES, PIPELINES } from './passes/pipelines.ts';
import { evaluate, Memory } from './eval.ts';
import { allocationText, runImage, type Rv32Image } from './backend/index.ts';
import { ssa, type SsaView } from './passes/analyses.ts';
import { imageAgrees, programAgrees } from './check.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import { formatF32, toBits } from './f32.ts';
import { localName, metaOf, stmtsOf, treeOf, type TypedModule } from './ir.ts';

function main(argv: string[]): number {
  const opts: Record<string, string | boolean> = {};
  let path: string | undefined;
  let run: string[] | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-p' || a === '--pipeline') opts.pipeline = argv[++i];
    else if (a === '--fn') opts.fn = argv[++i];
    else if (a === '-o' || a === '--out') opts.out = argv[++i];
    else if (a === '--run') {
      run = argv.slice(i + 1);
      break;
    } else if (a.startsWith('--')) opts[a.slice(2)] = true;
    else path = a;
  }
  if (opts.pipelines) {
    for (const [k, v] of Object.entries(PIPELINES)) console.log(`${k.padEnd(10)} ${v.steps().map(p => p.name).join(' ') || '(no passes)'}`);
    return 0;
  }
  if (opts.passes) {
    for (const [k, p] of Object.entries(PASSES)) console.log(`${k.padEnd(12)} ${p.help().summary}`);
    return 0;
  }
  if (!path) {
    console.error(
      'usage: typed <project dir | file.typed> [-p pipeline | -p pass,pass] [--tape] [--ir] [--stages] [--ssa] [--rv32] [--regs]\n' +
        '             [--listing] [--fn name] [-o file] [--check] [--run fn args…] | --pipelines | --passes',
    );
    return 2;
  }
  const project = readProject(path);
  const pipeline = String(opts.pipeline ?? project.meta.pipeline ?? 'r0');
  const passes = PIPELINES[pipeline] ? pipeline : pipeline.split(',');
  for (const p of typeof passes === 'string' ? [] : passes)
    if (!PASSES[p]) {
      console.error(`no pipeline or pass "${p}"; pipelines: ${Object.keys(PIPELINES).join(', ')}; passes: ${Object.keys(PASSES).join(', ')}`);
      return 2;
    }
  const build = compiler(project, passes, { trace: !!opts.stages, keep: 0 });
  try {
    build.get('r0');
  } catch (e) {
    if (e instanceof CompileError) {
      console.error(e.message);
      return 1;
    }
    throw e;
  }
  if (opts.tape) {
    const lines: string[] = [];
    for (const f of frontEnd(project).functions) {
      lines.push(`fn ${f.name}(${f.paramNames.join(', ')}) locals ${f.locals.map(l => l.name).join(' ')}`);
      for (const o of f.operations) lines.push(`  ${String(o.ordinal).padStart(3)}  ${o.op} ${o.operands.join(' ')}`);
    }
    console.log(typeof opts.fn === 'string' ? onlyFn(lines.join('\n'), opts.fn) : lines.join('\n'));
  }
  const show = (text: string) => console.log(typeof opts.fn === 'string' ? onlyFn(text, opts.fn) : text);
  const opt = build.get('optimized') as { module: TypedModule; steps: { pass: string; changed: boolean; text?: string }[] };
  if (opts.ir) show(`;; ${project.id} at r0\n${build.get('r0')}\n`);
  if (opts.stages)
    for (const s of opt.steps) show(`;; after ${s.pass}${s.changed ? '' : ' (no change)'}\n${s.text ?? ''}`);
  if (opts.ir) show(`;; ${project.id} after ${pipeline}\n${opt.module}\n`);
  if (opts.ssa) show(ssaText(opt.module));
  if (opts.rv32) show(String(tk.std.asm(build.get('rv32') as any)));
  if (opts.regs) show(allocationText(build.get('rv32') as any, build.get('machine') as any));
  const img = build.get('image') as Rv32Image;
  if (opts.listing) show(build.get('listing') as string);
  if (typeof opts.out === 'string') {
    mkdirSync(dirname(opts.out), { recursive: true });
    writeFileSync(opts.out, img.code);
    writeFileSync(opts.out + '.json', JSON.stringify({ program: img.program, entries: img.entries, fns: img.fns }, null, 2) + '\n');
    console.error(`wrote ${opts.out} (${img.code.length} bytes) and ${opts.out}.json`);
  }
  if (opts.check) {
    // the meaning: the optimized program against r0, in the evaluator; then the image against the evaluator
    const reports = [
      ['meaning', pipeline === 'r0' ? null : programAgrees(build.get('r0') as TypedModule, opt.module)],
      ['image', imageAgrees(opt.module, img)],
    ] as const;
    let failed = false;
    for (const [what, r] of reports) {
      if (!r) continue;
      const failures = r.cases - r.agree - r.inconclusive;
      console.log(`${what} (${pipeline}): ${r.agree} agree, ${r.inconclusive} inconclusive, ${failures} failures of ${r.cases}`);
      for (const f of r.failures) console.log('  ' + f);
      if (failures > r.failures.length) console.log(`  … and ${failures - r.failures.length} more`);
      if (failures) failed = true;
    }
    if (failed) return 1;
  }
  if (run) {
    const [fn, ...rest] = run;
    const f = opt.module.fn(fn);
    const params = metaOf(f).sig.params;
    const M = new Memory();
    const args = rest.map((x, i) =>
      x.startsWith('[') ? M.buffer(JSON.parse(x), `arg${i}`) : params[i] === 'f32' ? toBits(parseFloat(x)) : parseInt(x, 10) | 0,
    );
    const show = (r: ReturnType<typeof evaluate>) =>
      r.trap
        ? `trap (${r.trap})`
        : Array.isArray(r.result)
          ? `(${r.result.join(', ')})`
          : metaOf(f).sig.result === 'f32'
            ? formatF32(r.result as number)
            : String(r.result);
    const mem = M.bytes.slice(0, Math.max(1024, M.top));
    const e = evaluate(opt.module, fn, args, mem);
    const g = runImage(img, fn, args, mem, { limit: 1e9 });
    console.log(`evaluator: ${show(e)}  (${e.steps} statements)`);
    console.log(`image:     ${show(g)}  (${g.steps} instructions)`);
  }
  if (!opts.tape && !opts.ir && !opts.stages && !opts.ssa && !opts.rv32 && !opts.regs && !opts.listing && !opts.out && !opts.check && !run)
    console.log(
      `${project.id}: ${opt.module.fns.length} functions, pipeline ${pipeline}, image ${img.code.length} bytes`,
    );
  return 0;
}

/**
 * one function's part of a printed program: from the line that starts it (`fn NAME(`, `fn NAME`, `NAME:`) to the next
 * line that starts another; `;;` headings stay
 */
function onlyFn(text: string, name: string): string {
  const starts = (l: string) => /^(fn [\w$]+|[\w$]+:)/.test(l);
  const mine = (l: string) => l.startsWith(`fn ${name}(`) || l === `fn ${name}` || l.startsWith(`${name}:`);
  const out: string[] = [];
  let on = false;
  for (const l of text.split('\n')) {
    if (l.startsWith(';;')) out.push(l);
    else if (starts(l)) {
      on = mine(l);
      if (on) out.push(l);
    } else if (on) out.push(l);
  }
  return out.join('\n');
}

/** the single-assignment view of each function: per block its phis, then what each statement defines and reads */
function ssaText(mod: TypedModule): string {
  const out: string[] = [];
  for (const f of mod.fns) {
    const S = f.get(ssa as any) as SsaView;
    const nm = (n: string) => {
      const [l, k] = n.split('.');
      return `${localName(f, +l)}.${k}`;
    };
    out.push(`fn ${f.name}`);
    for (const b of f.blocks) {
      const lines: string[] = [];
      for (const p of S.phis.get(b) ?? [])
        lines.push(`${nm(p.name)} = phi(${[...p.args].map(([from, n]) => `${from ? from.name : 'entry'}: ${nm(n)}`).join(', ')})`);
      for (const s of stmtsOf(b)) {
        const reads = s.args.flatMap(t => treeOf(t as any)).filter(x => x.kind === 'get').map(x => nm(S.uses.get(x as any)!));
        const def = S.defs.get(s);
        lines.push(`${s.kind}${def ? ` ${nm(def)}` : ''}${reads.length ? ` <- ${reads.join(' ')}` : ''}`);
      }
      out.push(`  ${b.name}:`, ...lines.map(l => `    ${l}`));
    }
  }
  return out.join('\n');
}

process.exitCode = main(process.argv.slice(2));
