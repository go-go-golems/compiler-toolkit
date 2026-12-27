// Enumerate static pass calls, including conditional and repeated ones. Run with a Mesa 25.3.0 root.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2];
if (!root) throw Error('usage: node docs/catalogue.mjs path/to/mesa-25.3.0');
const base = 'https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/';
const sites = new Map();
for (const file of [
  'vulkan/anv_shader_compile.c',
  'compiler/brw/brw_nir.c',
  'compiler/brw/brw_compile_cs.cpp',
  'compiler/brw/brw_opt.cpp',
  'compiler/brw/brw_shader.cpp',
]) {
  const source = readFileSync(join(root, 'src/intel', file), 'utf8');
  const stripped = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (s) => s.replace(/[^\n]/g, ' '));
  const pattern =
    /\b(?:(?:LOOP_OPT_NOT_IDEMPOTENT|LOOP_OPT|OPT)\s*\(\s*|NIR_PASS(?:_V)?\s*\(\s*[^,]+,\s*[^,]+,\s*)((?:nir|brw|intel|anv)_\w+)/g;
  for (const m of stripped.matchAll(pattern)) {
    const line = source.slice(0, m.index).split('\n').length;
    if (!sites.has(m[1])) sites.set(m[1], []);
    sites.get(m[1]).push('[' + file.split('/').pop() + ' L' + line + '](' + base + file + '#L' + line + ')');
  }
}
console.log('# Mesa 25.3.0 pass call sites\n');
console.log(
  'The five files examined by [catalogue.mjs](catalogue.mjs) contain **' +
    sites.size +
    ' distinct named passes** in the macro calls below. This static index covers multiple shader stages. It excludes direct calls, generated rule bodies and helper functions. Conditional passes can be absent in a particular compile. Loops can revisit a single site. See [the design notes](mesa.md) for implementation coverage.\n',
);
console.log('| Pass | Call sites in source order within each file |\n| --- | --- |');
for (const name of [...sites.keys()].sort()) console.log('| `' + name + '` | ' + sites.get(name).join(' · ') + ' |');
