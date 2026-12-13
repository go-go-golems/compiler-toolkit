import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Capture } from '../src/js/capture.ts';

test('capture a real direct entry, changed IR, provenance and RV32 assembly without a runnable payload', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-js-capture-'));
  try {
    const dest = join(dir, 'twice.json');
    execFileSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', 'build/capture.ts', ':twice', dest, '--train']);
    const json = readFileSync(dest,'utf8');
    const data = JSON.parse(json) as Capture;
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
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
