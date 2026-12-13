import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { track } from '@go-go-golems/ctk-workbench';
import { decodeCapture } from '../src/js/decode.ts';

test('capture a real direct entry, changed IR, provenance and RV32 assembly without a runnable payload', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-js-capture-'));
  try {
    const dest = join(dir, 'twice.json');
    execFileSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', 'build/capture.ts', ':twice', dest, '--train']);
    const json = readFileSync(dest, 'utf8');
    const raw = JSON.parse(json);
    assert.ok(!('program' in raw.bytecode) && !('binary' in raw.assembly));
    raw.bytecode.program = 'not executable';
    raw.assembly.binary = 'not executable';
    const data = decodeCapture(JSON.stringify(raw));
    const steps = data.assembly.trace.functions.twice;
    const snapshots = steps.flatMap(s => s.ir ? [s.ir] : []);
    console.log('capture bytes', Buffer.byteLength(json), steps.filter(s => s.ir).map(s => s.stage).join(' '));
    assert.ok(!('program' in data.bytecode));
    assert.ok(!('binary' in data.assembly));
    assert.ok(data.summary.trace.functions.twice.some(s => s.ir?.ir === 'ign'));
    const typed = snapshots.find(s => s.ir === 'tjs')!;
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
  assert.throws(() => decodeCapture('{"format":"ctk-js-workbench/1","target":"constructor"}'), /native target/);
});
