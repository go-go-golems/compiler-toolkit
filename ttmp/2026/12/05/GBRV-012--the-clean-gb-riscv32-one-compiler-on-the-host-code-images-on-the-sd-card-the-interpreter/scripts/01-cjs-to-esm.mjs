// 01-cjs-to-esm.mjs — convert one CommonJS file of the lab to an ES module, for GBRV-012's port.
//
//   node 01-cjs-to-esm.mjs SRC DST [--map 'from=>to' ...] [--header TEXT]
//
// Handles the forms the lab uses: 'use strict'; const X = require('fs'|'path'|...) for node built-ins;
// const X = require('./a.js'); const { a, b: c } = require('./a.js'); module.exports = { ... }; on its own lines;
// require.main === module. --map rewrites a require path (exact string) to an import specifier, e.g.
// '../../imports/irwb-toolkit/src/index.js=>@go-go-golems/compiler-toolkit'. Anything else that mentions require,
// module.exports, exports. or __dirname is left in place and listed on stderr as TODO, and the exit code is 1, so no
// file is converted silently wrong.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const [src, dst, ...rest] = process.argv.slice(2);
const maps = new Map();
let header = null;
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === '--map') {
    const [a, b] = rest[++i].split('=>');
    maps.set(a, b);
  } else if (rest[i] === '--header') header = rest[++i];
}
const BUILTIN = new Set(['fs', 'path', 'child_process', 'os', 'crypto', 'url', 'util', 'assert', 'zlib']);
let text = readFileSync(src, 'utf8');
const lines = text.split('\n');
const out = [];
const todo = [];
let needsHere = false;
for (let i = 0; i < lines.length; i++) {
  let line = lines[i];
  if (/^\s*'use strict';\s*$/.test(line)) continue;
  if (/^#!/.test(line)) { out.push(line); continue; }
  let m;
  if ((m = line.match(/^const (\w+) = require\('([^']+)'\);\s*$/))) {
    const [, name, spec] = m;
    if (BUILTIN.has(spec)) out.push(`import ${name} from 'node:${spec}';`);
    else out.push(`import * as ${name} from '${maps.get(spec) ?? spec}';`);
    continue;
  }
  if ((m = line.match(/^const \{([^}]+)\} = require\('([^']+)'\);\s*$/))) {
    const [, names, spec] = m;
    const parts = names.split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.replace(/^(\w+)\s*:\s*(\w+)$/, '$1 as $2'));
    const from = BUILTIN.has(spec) ? `node:${spec}` : maps.get(spec) ?? spec;
    out.push(`import { ${parts.join(', ')} } from '${from}';`);
    continue;
  }
  if ((m = line.match(/^module\.exports = \{(.*)\};\s*$/))) {
    out.push(`export {${m[1].replace(/(\w+)\s*:\s*(\w+)/g, '$2 as $1')}};`);
    continue;
  }
  if (/require\.main === module/.test(line)) {
    line = line.replace('require.main === module', "import.meta.url === new URL(`file://${process.argv[1]}`).href");
  }
  if (/__dirname/.test(line)) needsHere = true, (line = line.replace(/__dirname/g, 'HERE'));
  if (/\brequire\(|module\.exports|\bexports\./.test(line)) todo.push(`${i + 1}: ${line.trim()}`);
  out.push(line);
}
let res = out.join('\n');
if (needsHere) {
  const at = res.search(/^import /m);
  const add = "import { fileURLToPath } from 'node:url';\nconst HERE = fileURLToPath(new URL('.', import.meta.url));\n";
  res = at >= 0 ? res.slice(0, at) + add + res.slice(at) : add + res;
}
if (header) res = header.replace(/\\n/g, '\n') + '\n' + res;
mkdirSync(dirname(dst), { recursive: true });
writeFileSync(dst, res);
for (const t of todo) console.error(`TODO ${dst}:${t}`);
process.exit(todo.length ? 1 : 0);
