// npm run capture -w apps/workbench -- input.js output.json [--target rv32] [--fn twice] [--train]
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { optimizerOptions } from '@go-go-golems/ctk-js/pipeline';
import { jsAdapter } from '../src/js/compiler.ts';
import { gatherJS } from './js-projects.ts';
import { blankJSProject } from '../src/js/projects.ts';
import { isNative } from '../src/js/targets.ts';
import { captureListing, format } from '../src/js/capture.ts';
import type { Capture } from '../src/js/capture.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    target: { type: 'string', default: 'rv32' },
    fn: { type: 'string', multiple: true },
    'max-callee': { type: 'string' },
    'no-eliminate-loads': { type: 'boolean' },
    train: { type: 'boolean' },
    script: { type: 'boolean' },
    'no-opt': { type: 'boolean' },
  },
});
const [input, dest] = positionals;
if (positionals.length !== 2 || !isNative(values.target)) {
  throw Error('Usage: capture <file.js|:example-id> <output.json> [--target rv32|x64|a64] [--fn NAME] [--script] [--no-opt] [--train] [--max-callee N] [--no-eliminate-loads]');
}
const example = input.startsWith(':') ? gatherJS().find(p => p.spec.id === input.slice(1)) : undefined;
if (input.startsWith(':') && !example) throw Error('Unknown example ' + input);
if (example?.spec.compile.options.mode === 'modules') throw Error('Module examples use Bytecode and Ign only.');
const file = example ? example.spec.compile.sources[0] : basename(input);
const source = example ? example.files[file] : readFileSync(input, 'utf8');
const mode = values.script ? 'script' : 'body';
const train = !!values.train;
const optimize = !values['no-opt'];
const settings = optimizerOptions({
  maxCallee: values['max-callee'] === undefined ? undefined : Number(values['max-callee']),
  eliminateLoads: values['no-eliminate-loads'] ? false : undefined,
});
const spec = blankJSProject('capture').compile;
Object.assign(spec, { sources: [file], trace: values.fn ?? (example ? [example.spec.focus.fn!] : ['*']), optimize, options: { mode, train, ...settings } });
const adapter = jsAdapter();
const log = (note: string) => console.error(note);
const summary = await adapter.compile({ [file]: source }, spec, log);
if (!summary.ok) throw Error(summary.diagnostics.map(d => d.message).join('\n'));
if (!Object.keys(summary.trace.functions).length) throw Error('No selected function was translated to Ign');
const bytecode = captureListing(await adapter.output('bytecode', log));
const assembly = captureListing(await adapter.output(values.target, log));
if (!Object.values(assembly.trace.functions).some(steps => steps.some(s => s.ir?.ir === values.target))) {
  throw Error('No selected function reached ' + values.target + '. Check --fn and the compiler diagnostics.');
}
const capture: Capture = { format, file, source, mode, optimize, train, ...settings, target: values.target, summary, bytecode, assembly };
const json = JSON.stringify(capture);
writeFileSync(dest, json, { flag: 'wx' });
log('Saved ' + dest + ' (' + Buffer.byteLength(json) + ' bytes)');
