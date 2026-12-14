import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { track } from '@go-go-golems/ctk-workbench';
import { gatherJS } from '../build/js-projects.ts';
import { compileSource, translate } from '@go-go-golems/ctk-js/browser';
import { inspection } from '../src/js/experiment.ts';
import { jsAdapter } from '../src/js/compiler.ts';
import { decodeCapture } from '../src/js/decode.ts';

test('capture a real direct entry, changed IR, provenance and RV32 assembly without a runnable payload', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-js-capture-'));
  try {
    const dest = join(dir, 'twice.json');
    execFileSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', 'build/capture.ts', ':twice', dest, '--train', '--max-callee', '0', '--no-eliminate-loads']);
    const json = readFileSync(dest, 'utf8');
    const raw = JSON.parse(json);
    assert.ok(!('program' in raw.bytecode) && !('binary' in raw.assembly));
    raw.bytecode.program = 'not executable';
    raw.assembly.binary = 'not executable';
    const data = decodeCapture(JSON.stringify(raw));
    const steps = data.assembly.trace.functions.twice;
    assert.equal(data.maxCallee, 0);
    assert.equal(data.eliminateLoads, false);
    assert.ok(!steps.some(s => s.stage === 'tjs.inline'));
    assert.ok(!steps.some(s => s.stage === 'tjs.eliminate-loads'));
    const snapshots = steps.flatMap(s => s.ir ? [s.ir] : []);
    console.log('capture bytes', Buffer.byteLength(json), steps.filter(s => s.ir).map(s => s.stage).join(' '));
    assert.ok(!('program' in data.bytecode));
    assert.ok(!('binary' in data.assembly));
    assert.ok(data.summary.trace.functions.twice.some(s => s.ir?.ir === 'ign'));
    const typed = snapshots.find(s => s.ir === 'tjs')!;
    assert.ok(typed.lines.some(l => l.help?.includes('double-precision')));
    assert.ok(typed.lines.some(l => l.lineage?.rows.some(r => r.ir === 'source' && r.how.startsWith('main.js:'))));
    assert.ok(snapshots.some(s => s.ir === 'mid' && s.fn === 'twice#direct'));
    assert.ok(steps.some(s => s.group === 'mid' && s.stage !== 'lower'));
    assert.ok(snapshots.some(s => s.ir === 'rv32' && s.blocks.length > 0));
    assert.match(data.assembly.text.split('\n')[data.assembly.index.twice], /^f\d+:$/);
    // The addition can be followed from Ign to the helper call, and an import compares as the live trace does.
    const path = (c: typeof data) => {
      const all = [...c.summary.trace.functions.twice, ...c.assembly.trace.functions.twice].flatMap((s, step) => (s.ir ? [{ step, snap: s.ir }] : []));
      const at = all.findIndex(s => s.snap.ir === 'mid');
      const line = all[at].snap.lines.findIndex(l => l.text.includes('f64.add'));
      return { all, steps: track(all, at, line) };
    };
    const { all, steps: followed } = path(data);
    assert.deepEqual(followed, path(JSON.parse(json)).steps);
    const texts = followed.map((t, i) => (t.line === undefined ? t.did : all[i].snap.lines[t.line].text.trim()));
    assert.match(texts[0], /= add /);
    assert.ok(texts.some(t => t.includes('__adddf3(')) && texts.at(-1)!.includes('__adddf3'), texts.join('\n'));
    const { symbols, notes, text, index } = data.assembly;
    const symbol = symbols![index.twice];
    assert.equal(symbol.name, 'twice#direct');
    assert.ok(symbol.offset > 0);
    assert.match(text.split('\n')[symbol.end], /\.size/);
    assert.ok(notes![index.twice].help.includes('code +0x'));
    for (const [i, line] of text.split('\n').entries()) {
      if (line.includes('call\t__adddf3')) assert.match(notes![i].help, /add two doubles/);
    }
    // The helper call is the followed addition's, in the assembly as in the last IR; the frame is no value's.
    const last = all.at(-1)!.snap.lines[followed.at(-1)!.line!];
    const lines = text.split('\n');
    const recorded = data.assembly.code!;
    const own = lines.flatMap((l, i) => (recorded[i]?.values?.includes(last.id!) ? [l.trim()] : []));
    assert.deepEqual(own, ['call\t__adddf3']);
    const ids = new Set(all.at(-1)!.snap.lines.map(l => l.id));
    for (let i = index.twice + 1; i < symbol.end; i++) {
      const c = recorded[i];
      assert.ok(lines[i].endsWith(':') || c.part || c.values, lines[i]);
      for (const id of c.values ?? []) assert.ok(ids.has(id), `${lines[i]} names a value of the last IR`);
    }
    assert.ok(lines.some((l, i) => recorded[i]?.part === 'prologue' && recorded[i].writes?.includes('sp') && l.includes('addi')));
    // Every bytecode instruction that became an Ign value names it.
    const add = data.bytecode.text.split('\n').findIndex(l => /^\s+\d+\s+Add/.test(l));
    assert.ok(data.bytecode.code![add].values!.includes(all[0].snap.lines[followed[0].line!].id!));
    const savedEnd = raw.assembly.symbols[index.twice].end;
    raw.assembly.symbols[index.twice].end = index.twice;
    assert.throws(() => decodeCapture(JSON.stringify(raw)), /function range/);
    raw.assembly.symbols[index.twice].end = savedEnd;
    raw.assembly.index.twice = -1;
    assert.throws(() => decodeCapture(JSON.stringify(raw)), /nonnegative/);
    raw.assembly.index.twice = 0;
    raw.summary.trace.functions.twice.find((s: { ir?: unknown }) => s.ir).ir.blocks[0].succs = ['missing'];
    assert.throws(() => decodeCapture(JSON.stringify(raw)), /successor/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('only versioned, data-only JS traces are recognized', () => {
  assert.throws(() => decodeCapture('{"format":"ctk-stages/1"}'), /ctk-js-workbench/);
  assert.throws(() => decodeCapture('{"format":"ctk-js-workbench/2","target":"constructor"}'), /native target/);
});

test('a hot call changes across budget edits while the worker reuses the same source and profile', async () => {
  const { spec, files } = gatherJS().find(p => p.spec.id === 'hot-call')!;
  const adapter = jsAdapter();
  const messages: string[] = [];
  async function inspect(settings: Record<string, unknown>) {
    const progress = (note: string) => messages.push(note);
    const compile = { ...spec.compile, trace: ['sum'], options: { ...spec.compile.options, train: true, ...settings } };
    const summary = await adapter.compile(files, compile, progress);
    assert.ok(summary.ok, JSON.stringify(summary.diagnostics));
    const output = await adapter.output('x64', progress);
    const last = output.trace.functions.sum.filter(s => s.ir).at(-1)!.ir!;
    const live = new Set(last.lines.map(l => l.id));
    const links = Object.values(output.code!).flatMap(line => line.values ?? []);
    assert.ok(links.length && links.every(id => live.has(id)));
    const experiment = output.experiment!;
    assert.equal(summary.graph?.stages.find(s => s.name === 'profile')?.runs, messages.includes('reusing bytecode and Ign') ? 1 : 0);
    assert.equal(output.graph?.stages.find(s => s.name === 'profile')?.runs, 1);
    const mid = experiment.passes.find(p => p.id === 'mid/function/initial-gvn')!;
    assert.equal(mid.status, Array.isArray(settings.disabled) && settings.disabled.includes(mid.id) ? 'disabled' : 'executed');
    assert.equal(output.trace.functions.sum.some(s => s.occurrence === mid.id), mid.status === 'executed');
    const inline = experiment.passes.find(p => p.id === 'tjs.inline')!;
    assert.equal(inline.controls![0].name, 'maxCallee');
    const decision = experiment.decisions!.find(d => d.fn === 'sum' && d.occurrence === inline.id)!;
    assert.equal(decision.facts!.callee, 'twice');
    assert.equal(decision.outcome, settings.maxCallee === 0 ? 'Kept call' : 'Inlined');
    assert.ok(experiment.allocations!.registers!.some(r => r.fn === 'sum' && r.stats.values > 0));
    if (settings.eliminateLoads === false && settings.maxCallee === undefined)
      assert.deepEqual(experiment.passes.filter(p => p.id.startsWith('tjs.')).map(p => p.status), ['reused', 'reused', 'reused', 'disabled', 'executed']);
    const steps = output.trace.functions.sum.filter(s => s.group === 'tjs');
    return steps;
  }
  const base = await inspect({});
  await inspect({ disabled: ['mid/function/initial-gvn'] });
  const afterInline = (steps: typeof base) => {
    const i = steps.findIndex(s => s.stage === 'tjs.inline');
    assert.ok(i > 0);
    return steps[i].ir ?? steps[i - 1].ir!;
  };
  const callsTwice = (snap: ReturnType<typeof afterInline>) => snap.lines.some(l => /call_direct twice .* hot$/.test(l.text.trim()));
  // A generic continuation can still call twice. Only the hot copy should be removed.
  assert.ok(callsTwice(base[0].ir!), base[0].ir!.lines.map(l => l.text).join('\n'));
  assert.ok(!callsTwice(afterInline(base)), afterInline(base).lines.map(l => l.text).join('\n'));
  assert.ok(base.some(s => s.stage === 'tjs.eliminate-loads'));
  const suffix = await inspect({ eliminateLoads: false });
  assert.ok(!callsTwice(afterInline(suffix)));
  const variant = await inspect({ maxCallee: 0, eliminateLoads: false });
  // Even a refused inline can drop a temporary resume state. Check the actual call.
  assert.ok(callsTwice(afterInline(variant)));
  assert.ok(!variant.some(s => s.stage === 'tjs.eliminate-loads'));
  assert.equal(messages.filter(s => s === 'generating bytecode').length, 1);
  assert.equal(messages.filter(s => s === 'record profile').length, 1);
  assert.ok(messages.includes('reuse profile'));
  const edited = await adapter.compile({ ...files, 'main.js': 'return 7' }, spec.compile, note => messages.push(note));
  assert.ok(!edited.functions.some(f => f.name === 'sum'));
  assert.equal(messages.filter(s => s === 'generating bytecode').length, 2);
});

test('equal-sized literal sites stay distinct across replay and count executions, not passes', () => {
  // Include a trained numeric call so the optimizer has a specialized region to edit.
  const source = readFileSync('projects/js/shapes/main.js', 'utf8').replace('return [area(a), area(b)]',
    readFileSync('projects/js/hot-call/main.js', 'utf8'));
  const ign = translate(compileSource(source).program).module;
  const session = inspection(ign, ign.fns.map(f => f.name), new Map());
  session.graph.set('training', 'record');
  const { allocations } = session.optimize({}).experiment;
  assert.ok(allocations?.training);
  const sites = allocations.training.sites.filter(s => s.kind === 'literal:2');
  assert.deepEqual(sites.map(s => s.count), [1, 1]);
  assert.ok(sites.every(s => s.fn));
  const variant = session.optimize({ disabled: ['tjs.virtualize'] }).experiment;
  assert.ok(variant.allocations);
  assert.deepEqual(variant.allocations.training, allocations.training);
  assert.equal(variant.passes.find(p => p.id === 'tjs.virtualize')!.status, 'disabled');
  assert.equal(variant.allocations.objects, undefined);
  session.graph.set('training', undefined);
  assert.equal(session.optimize({}).experiment.allocations?.training, undefined);
});
