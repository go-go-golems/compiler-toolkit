import { tk } from '@go-go-golems/compiler-toolkit';
import { compile } from '@go-go-golems/ctk-c';
import { compileSource, translate } from '@go-go-golems/ctk-js/browser';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

function inspect(program, name) {
  let blocks = 0, visits = 0, points = 0, slots = 0, selected = 0, kept = 0;
  for (const f of program.fns) {
    const live = tk.std.liveness(f, { coverage: 'all' });
    blocks += f.blocks.length;
    visits += live.iterations;
    const ops = f.values().filter(v => v.kind !== 'arg');
    const all = live.across(new Set(ops));
    const exits = live.across(new Set(f.blocks.map(b => b.terminator).filter(Boolean)));
    points += all.size;
    selected += exits.size;
    for (const a of all.values()) slots += a.length;
    for (const [t, a] of exits) {
      assert.deepEqual(a, all.get(t));
      kept += a.length;
    }
  }
  assert.ok(blocks && visits >= blocks && selected && selected < points);
  console.log({ name, blocks, visits, points, slots, selected, kept });
}
const source = name => readFileSync('apps/workbench/projects/' + name, 'utf8');
inspect(translate(compileSource(source('js/sort/main.js')).program).module, 'Ign sort');
inspect(compile(source('examples/freestanding.c'), 'freestanding.c').program.ir, 'Mid freestanding');
