// pass tracing (the toolkit's instruments around ctk-c's stages, mid's optimizer and the backends) watches and changes nothing: the Wasm
// bytes, the x86-64 and AArch64 assembly and the RV32 image are the same with a trace of every function as without
// one; and the trace has what the views show (every optimizer pass, the IR after the steps that changed a function)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compileProgram } from '@go-go-golems/ctk-c';
import { compileMid } from '@go-go-golems/ctk-backend';
import { compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';
import { OPT_PASSES } from '@go-go-golems/ctk-mid';
import { buildLibcPack } from '../build/libc-pack.ts';
import { gatherExamples } from '../build/projects.ts';
import { ctkAdapter, toAbs } from '../src/ctk.ts';
import type { NativeBackends } from '../src/ctk.ts';
import { layered, searchFiles } from '../src/vfs.ts';
import '../src/native.ts';

const pack = buildLibcPack();
const native = (globalThis as unknown as { ctkNative: NativeBackends }).ctkNative;
const examples = gatherExamples();

for (const ex of examples) {
  test(`${ex.spec.id}: the output is the same with a trace of every function as without`, async () => {
    const a = ctkAdapter({ libc: pack, native: async () => native });
    const spec = { ...ex.spec.compile, trace: ['*'] };
    const sum = await a.compile(ex.files, spec, () => {});
    assert.ok(sum.ok, JSON.stringify(sum.diagnostics));
    // the same compile, untraced: ctk-c directly, over the same files and library
    const hosted = spec.options.hosted !== false;
    const files = layered(new Map(Object.entries(ex.files).map(([p, t]) => [toAbs(p), t])), a.libc.files);
    const dirs = [...(spec.include ?? []).map(toAbs), ...(hosted ? a.libc.include : a.libc.include.slice(-1))];
    const plain = () =>
      compileProgram(
        spec.sources.map(s => ({ path: toAbs(s), text: ex.files[s] })),
        { resolve: (n, ang, from, next) => searchFiles(files, n, ang, from, next, dirs), libc: hosted ? a.libc : null, defines: spec.defines, optimize: spec.optimize },
      ).program;
    const wasm = await a.output('wasm', () => {});
    assert.deepEqual(wasm.binary, wasmBinary(plain()));
    for (const target of ['x64', 'a64'] as const) {
      const p = plain();
      const o = await a.output(target, () => {});
      assert.equal(o.text, compileMid(p.module, p.ir, { target }).asm, `${target} assembly`);
    }
    const p = plain();
    const rv = await a.output('rv32', () => {});
    assert.deepEqual(rv.binary, compileRv32Mid(p.module, p.ir).image, 'the RV32 image');
    // the trace: front end, link, lower, the optimizer's passes, dead; each traced function's first step has its IR
    const names = new Set(sum.trace.stages.map(s => s.name));
    for (const s of ['preprocess', 'parse', 'analyze', 'link', 'lower', 'dead']) assert.ok(names.has(s), `stage ${s}`);
    for (const fn of Object.values(sum.trace.functions)) assert.ok(fn[0].ir && fn[0].changed, 'the first step has the IR');
    // the backends' stages, for the targets made
    assert.ok(wasm.trace.stages.some(s => s.name === 'reducible'));
    assert.ok(rv.trace.stages.some(s => s.name === 'select-rv32' && s.group === 'rv32'));
  });
}

test('the optimizer reports every pass it runs, on every function', async () => {
  const loops = examples.find(e => e.spec.id === 'loops')!;
  const a = ctkAdapter({ libc: pack });
  const sum = await a.compile(loops.files, { ...loops.spec.compile, trace: ['sum_squares'] }, () => {});
  const ran = new Set(sum.trace.stages.filter(s => s.group === 'mid').map(s => s.name));
  for (const p of OPT_PASSES) if (p !== 'tre') assert.ok(ran.has(p), `pass ${p}`);
  const steps = sum.trace.functions['sum_squares'];
  assert.ok(steps.length > 8);
  // inline (square into sum_squares) changes it; the last step's IR has no call left
  const inline = steps.find(s => s.stage === 'inline');
  assert.ok(inline?.changed, 'inline changed sum_squares');
  const last = [...steps].reverse().find(s => s.ir)!;
  assert.ok(!last.ir!.lines.some(l => /\bcall\b/.test(l.text)), 'no call after the optimizer');
  // each line of the IR carries its value and its C position
  assert.ok(last.ir!.lines.some(l => l.ref && l.loc && /loops\.c:\d+:\d+$/.test(l.loc)));
  assert.ok(last.ir!.blocks.length >= 2);
});

test('lineage: a value of the optimized IR, back to its C line', async () => {
  const fib = examples.find(e => e.spec.id === 'fib')!;
  const a = ctkAdapter({ libc: pack });
  const sum = await a.compile(fib.files, fib.spec.compile, () => {});
  const steps = sum.trace.functions['gcd'];
  const last = [...steps].reverse().find(s => s.ir)!.ir!;
  const line = last.lines.find(l => l.ref && /rem_u/.test(l.text))!;
  assert.ok(line, 'gcd has a remainder');
  const L = await a.lineage('mid', 'gcd', line.ref!);
  assert.equal(L.fn, 'gcd');
  assert.ok(L.rows.some(r => r.ir === 'source' && /b == 0 \? a : gcd\(b, a % b\)/.test(r.text)), JSON.stringify(L.rows));
  await assert.rejects(a.lineage('x64', 'gcd', line.ref!), /no x64 IR kept/);
});

test('a compile error comes back with its position', async () => {
  const a = ctkAdapter({ libc: pack });
  const sum = await a.compile({ 'bad.c': 'int main(void) {\n  return x;\n}\n' }, { sources: ['bad.c'], include: [], defines: {}, target: 'wasm', optimize: true, trace: ['*'], options: {} }, () => {});
  assert.equal(sum.ok, false);
  const d = sum.diagnostics[0];
  assert.deepEqual([d.file, d.line], ['bad.c', 2]);
  assert.match(d.message, /x/);
});
