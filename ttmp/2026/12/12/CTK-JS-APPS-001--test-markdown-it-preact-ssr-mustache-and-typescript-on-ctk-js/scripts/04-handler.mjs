// Show the handler arguments in the library and in a dependency-free reduction.
// The reduction only needs to compile. No package or runtime calls are executed.
import { readFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileSource, compileWhole, speculateWhole, translate } from '@go-go-golems/ctk-js';

const small = `
function reduced(x) {
  let delta = 1.5;
  try {
    x();
    delta = 0;
    ++x;
  } catch (e) {}
  return delta;
}`;

function inspect(text, name) {
  const { module } = translate(compileSource(text).program);
  const { tjs, rejected } = speculateWhole(module);
  console.log(name, 'TJS rejections', JSON.stringify([...rejected]));
  tjs.apply(tk.std.verifySSA);
  console.log(name, 'verified SSA');
  const fn = tjs.fns.find(f => f.name === name);
  for (const end of fn.values('catch_branch')) {
    const handler = end.edges[0];
    if (!handler.args.some(v => v.kind === 'int32_to_float64')) continue;
    console.log(end.block.name, 'to', handler.block.name, 'on throw with', handler.args.map(v => v.ref).join(' '));
    for (const v of end.block.values()) console.log(' ', v.ref, v.kind, v.loc?.where);
  }
  return module;
}
inspect(readFileSync(new URL('work/markdown.js', import.meta.url), 'utf8'), 'encode2');
const reduced = inspect(small, 'reduced');
try {
  compileWhole(reduced);
  console.log('reduced compiled');
} catch (e) {
  console.log(String(e));
  process.exitCode = 1;
}
