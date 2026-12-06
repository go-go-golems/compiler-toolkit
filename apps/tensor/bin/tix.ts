#!/usr/bin/env -S node --conditions=ctk-source
// tix — compile a Tix program to CUDA, printing what each stage made.
//
//   tix <file.tix> [options]
//     --fn NAME             the function to lower (default: the first)
//     --pass P              apply a pass, in order: inline, split-sum, contract, split-k:W[:stmts], split-max:W[:stmts]
//     --print STAGES        comma-separated: tix, optimized, unfused, fused, tiled, warped, schedule, cuda, manifest,
//                           history, all (default: cuda)
//     --fusion rule|unfused fusion decision (default rule)
//     --loops rule|none     tiled contractions (default rule)
//     --warps rule|none     warp lanes for split reductions (default: rule with --split, else none)
//     --split               split-aware scheduling (a split sum is a tileable contraction; warp lanes)
//     --stage2              one kernel per statement, nothing tiled (--fusion unfused --loops none --warps none)
//     -o FILE               write the CUDA unit to FILE
//     --check               check each pass against the origin on sample inputs (exact or within the error bound)
//     --gpu                 compile and run the CUDA unit on CUDA_REMOTE_HOST, against the f32 meaning, in every mode
//     --gpu-describe        print the GPU machine's GPU, driver and compiler, and exit
import { readFileSync, writeFileSync } from 'node:fs';
import { checkMeaning } from '../src/check.ts';
import { compile } from '../src/index.ts';
import { TixSyntaxError } from '../src/parser.ts';
import { relation } from '../src/passes.ts';
import { checkCuda, describeGpu } from '../src/remote.ts';
import { type SchedulePlan } from '../src/strategy.ts';

const stages = ['tix', 'optimized', 'unfused', 'fused', 'tiled', 'warped', 'schedule', 'cuda', 'manifest', 'history'];
function usage(message?: string): never {
  if (message) process.stderr.write(`tix: ${message}\n`);
  process.stderr.write(
    'usage: tix <file.tix> [--fn NAME] [--pass P]... [--print ' +
      stages.join(',') +
      '|all] [--fusion rule|unfused] [--loops rule|none] [--warps rule|none] [--split] [--stage2] [-o FILE] [--check] [--gpu]\n' +
      '       tix --gpu-describe\n',
  );
  process.exit(2);
}

async function main(argv: string[]) {
  let file: string | undefined, fn: string | undefined, out: string | undefined;
  const passes: string[] = [];
  let print = ['cuda'];
  const plan: { -readonly [K in keyof SchedulePlan]: SchedulePlan[K] } = {};
  let check = false,
    gpu = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i] ?? usage(`${a} needs a value`);
    if (a === '--fn') fn = next();
    else if (a === '--pass') passes.push(next());
    else if (a === '--print') print = next().split(',');
    else if (a === '--fusion') {
      const v = next();
      if (v !== 'rule' && v !== 'unfused') usage('--fusion is rule or unfused');
      plan.fusion = v;
    } else if (a === '--loops') {
      const v = next();
      if (v !== 'rule' && v !== 'none') usage('--loops is rule or none');
      plan.loops = v;
    } else if (a === '--warps') {
      const v = next();
      if (v !== 'rule' && v !== 'none') usage('--warps is rule or none');
      plan.warps = v;
    } else if (a === '--split') plan.split = true;
    else if (a === '--stage2') Object.assign(plan, { fusion: 'unfused', loops: 'none', warps: 'none' });
    else if (a === '-o') out = next();
    else if (a === '--check') check = true;
    else if (a === '--gpu') gpu = true;
    else if (a === '--gpu-describe') {
      console.log(JSON.stringify(await describeGpu(), null, 1));
      return;
    } else if (a === '-h' || a === '--help') usage();
    else if (a.startsWith('-')) usage(`unknown option ${a}`);
    else if (file) usage('one file at a time');
    else file = a;
  }
  if (!file) usage('no input file');
  if (print.includes('all')) print = stages;
  for (const p of print) if (!stages.includes(p)) usage(`unknown stage ${p}: ${stages.join(', ')}`);

  const g = compile(readFileSync(file, 'utf8'), { passes, ...(fn && { fn }), plan }, file);
  const section = (title: string, text: string) => console.log(`;; ---- ${title} ----\n${text.trimEnd()}\n`);
  const scheduled = () => g.get('scheduled');
  const name = () => g.get('fn').name;
  for (const p of print)
    switch (p) {
      case 'tix':
        section('tix (parsed)', String(g.get('parsed')));
        break;
      case 'optimized':
        section(`optimized (${passes.join(', ') || 'no passes'})`, String(g.get('optimized')));
        break;
      case 'unfused':
      case 'fused':
      case 'tiled':
      case 'warped':
        section(`${p} (${name()})`, String(scheduled()[p]));
        break;
      case 'schedule':
        section(
          'schedule',
          g
            .get('schedule')
            .kernels.map(k => `${k.name}: ${k.kind} [${k.group.statements.join(', ')}]${k.group.reasons.length ? ' ' + k.group.reasons.join('; ') : ''}`)
            .join('\n'),
        );
        break;
      case 'manifest':
        section('manifest', JSON.stringify(g.get('cuda').kernels, null, 1));
        break;
      case 'history': {
        const lines: string[] = [];
        for (const v of scheduled().warped.fn(name()).values()) lines.push(String(v.trace()));
        section('history of the kernels', lines.join('\n'));
        break;
      }
      case 'cuda':
        if (!out) console.log(g.get('cuda').source);
        break;
    }
  if (out) {
    writeFileSync(out, g.get('cuda').source);
    process.stderr.write(`tix: wrote ${out} (${g.get('cuda').kernels.length} kernels)\n`);
  }
  if (check) {
    // an exact pass against the revision before it, bit for bit; a pass that changes rounding against the origin,
    // within its running error bound (the workbench's gate)
    for (let i = 0; i < passes.length; i++) {
      const base = relation(passes[i]) === 'exact' ? passes.slice(0, i) : [];
      const before = compile(readFileSync(file, 'utf8'), { passes: base, ...(fn && { fn }) }, file).get('fn');
      const after = compile(readFileSync(file, 'utf8'), { passes: passes.slice(0, i + 1), ...(fn && { fn }) }, file).get('fn');
      const r = checkMeaning(before, after, relation(passes[i]));
      process.stderr.write(
        `tix: ${passes[i]} (${relation(passes[i])}): ${r.ok ? 'agrees' : 'DIFFERS: ' + r.reason} on ${r.cases} cases\n`,
      );
      if (!r.ok) process.exitCode = 1;
    }
  }
  if (gpu) {
    const r = await checkCuda(g.get('fn'), g.get('cuda'));
    process.stderr.write(
      `tix: GPU ${r.ok ? 'agrees with the f32 meaning' : 'DIFFERS: ' + r.reason} (${r.compared} cases x modes, modes ${JSON.stringify(r.modes)})\n`,
    );
    if (!r.ok) process.exitCode = 1;
  }
}

main(process.argv.slice(2)).catch(error => {
  if (error instanceof TixSyntaxError) process.stderr.write(`${error.message}\n`);
  else process.stderr.write(`tix: ${error instanceof Error ? error.message : error}\n`);
  process.exit(1);
});
