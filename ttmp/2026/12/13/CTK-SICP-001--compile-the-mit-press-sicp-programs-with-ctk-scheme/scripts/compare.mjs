// Only the pinned MIT Press definitions and reviewed invocations from programs.mjs.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile, decode } from '@go-go-golems/ctk-scheme';
import { buildHost, compileNative } from '@go-go-golems/ctk-run/native';
import { chapters, programs } from './programs.mjs';

const run = (cmd, args, input) => execFileSync(cmd, args, { input, encoding: 'utf8', stdio: 'pipe' }).trim();
const show = x => typeof x === 'boolean' ? (x ? '#t' : '#f') : String(x);
const dir = mkdtempSync(join(tmpdir(), 'ctk-sicp-'));
const totals = chapters.map(lines => ({
  definitions: lines.filter(line => line.startsWith('(define ')).length,
  selected: new Set(), passed: new Set(), programs: 0, ok: 0,
}));
try {
  const host = buildHost(dir);
  console.log('reference', run('guile', ['--version']).split('\n')[0]);
  for (const { name, chapter, source, ranges, sites } of programs) {
    const count = totals[chapter - 1];
    count.programs++;
    for (const [c, i] of sites) totals[c - 1].selected.add(i);
    const record = { chapter, name, ranges };
    try {
      const file = join(dir, name + '.scm');
      writeFileSync(file, source);
      record.guile = run('guile', ['--no-auto-compile', '-c',
        '(write (primitive-load (cadr (command-line))))', file]);
      assert.match(record.guile, /^(?:-?\d+|#t)$/);
      const app = compile(source, name + '.scm');
      record.mid = show(app.run());
      assert.equal(record.mid, record.guile);
      const bytes = app.wasm();
      const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes));
      record.wasm = show(decode(wasm.exports.main()));
      assert.equal(record.wasm, record.guile);
      const so = join(dir, name + '.so');
      compileNative(app.program, so, dir);
      const result = run(host, [], 'instantiate 0 ' + so + '\ninvoke 0 x6d61696e\n');
      assert.match(result, /^ok\nok [0-9a-f]+$/);
      record.native = show(decode(BigInt.asIntN(64, BigInt('0x' + result.split(' ').pop()))));
      assert.equal(record.native, record.guile);
      record.wasmBytes = bytes.length;
      for (const [c, i] of sites) totals[c - 1].passed.add(i);
      count.ok++;
    } catch (error) {
      record.error = String(error.message);
      process.exitCode = 1;
    }
    console.log(JSON.stringify(record));
  }
  totals.forEach(({ definitions, selected, passed, programs, ok }, i) => {
    console.log(JSON.stringify({ chapter: i + 1, definitions, selected: selected.size,
      passed: passed.size, programs, ok }));
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
