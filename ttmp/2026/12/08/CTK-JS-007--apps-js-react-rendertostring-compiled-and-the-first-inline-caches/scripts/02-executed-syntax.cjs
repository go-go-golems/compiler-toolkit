// 02-executed-syntax.cjs — which syntax the functions a probe driver actually runs contain.
//
//   NODE_V8_COVERAGE=<dir> node <driver.cjs>        (writes V8's precise coverage, one JSON file per process)
//   node 02-executed-syntax.cjs <dir> <file-substring>…
//
// For each script whose URL contains one of the substrings: the functions with a non-zero count in V8's coverage
// (block granularity: a block with count 0 inside a run function is cut out), and, over the source text of the run
// blocks, counts of constructs found by regular expressions over the text (approximate: a construct inside a string
// or comment is counted too). Prints one table per script.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const url = require('node:url');
const [dir, ...subs] = process.argv.slice(2);
const CONSTRUCTS = {
  'try': /\btry\s*\{/g, 'catch': /\bcatch\s*[({]/g, 'finally': /\bfinally\s*\{/g, 'throw': /\bthrow\b/g,
  'class': /\bclass\s+[A-Za-z_$]/g, 'function*': /\bfunction\s*\*/g, 'yield': /\byield\b/g, 'async': /\basync\b/g, 'await': /\bawait\b/g,
  'arrow =>': /=>/g, 'spread/rest ...': /\.\.\.[A-Za-z_$[{(]/g, 'for-of': /\bfor\s*\((?:const|let|var)?\s*[^;)]*\bof\b/g, 'for-in': /\bfor\s*\((?:const|let|var)?\s*[A-Za-z_$]+\s+in\b/g,
  'template `': /`/g, 'switch': /\bswitch\s*\(/g, 'labelled': /^\s*[A-Za-z_$][\w$]*:\s*(?:for|while|do|switch)\b/gm, 'do-while': /\bdo\s*\{/g,
  'arguments': /\barguments\b/g, 'this': /\bthis\b/g, 'new': /\bnew\s+[A-Za-z_$]/g, 'typeof': /\btypeof\b/g, 'instanceof': /\binstanceof\b/g,
  'delete': /\bdelete\b/g, 'in operator': /\s\bin\s+[A-Za-z_$]/g, '?.': /\?\.[A-Za-z_$([]/g, '??': /\?\?/g, 'getter/setter': /\b[gs]et\s+[A-Za-z_$][\w$]*\s*\(/g,
  'regexp literal': /(?:^|[=(,:!&|?;{}\[]\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]])*\]|[^\/\\\n])+\/[dgimsuy]*/gm,
  'Symbol.': /\bSymbol\.[a-zA-Z]+/g, 'Symbol.for': /\bSymbol\.for\b/g, '.call(': /\.call\(/g, '.apply(': /\.apply\(/g, '.bind(': /\.bind\(/g,
  'Object.': /\bObject\.[a-zA-Z]+/g, 'Array.': /\bArray\.[a-zA-Z]+/g, 'Math.': /\bMath\.[a-zA-Z0-9]+/g, 'JSON.': /\bJSON\.[a-zA-Z]+/g,
  'new Map': /\bnew Map\b/g, 'new Set': /\bnew Set\b/g, 'new WeakMap': /\bnew WeakMap\b/g, 'Promise': /\bPromise\b/g, 'Error(': /\bError\(/g,
  'bigint literal': /\b\d+n\b/g, 'float literal': /\b\d+\.\d+|\b\d+e[+-]?\d+/g,
};
const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
for (const sub of subs) {
  const script = files.flatMap(f => f.result).find(s => s.url.includes(sub));
  if (!script) { console.log(`${sub}: no coverage`); continue; }
  const file = script.url.startsWith('file:') ? url.fileURLToPath(script.url) : script.url;
  const text = fs.readFileSync(file, 'utf8');
  // run text: a char is run if the innermost range covering it has count > 0
  const run = new Uint8Array(text.length);
  const ranges = script.functions.flatMap(fn => fn.ranges).sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset));
  for (const r of ranges) run.fill(r.count > 0 ? 1 : 0, r.startOffset, r.endOffset);
  let runText = '';
  for (let i = 0; i < text.length; i++) runText += run[i] ? text[i] : ' ';
  const fnsRun = script.functions.filter(f => f.ranges[0].count > 0).length;
  const counts = Object.entries(CONSTRUCTS).map(([k, re]) => [k, (runText.match(re) || []).length, (text.match(re) || []).length]);
  const ran = [...run].reduce((n, b) => n + b, 0);
  console.log(`\n${path.basename(file)}: ${fnsRun} of ${script.functions.length} functions run; ${ran} of ${text.length} characters in run blocks`);
  console.log('construct'.padEnd(18), 'in run code'.padStart(12), 'in file'.padStart(9));
  for (const [k, a, b] of counts) if (b) console.log(k.padEnd(18), String(a).padStart(12), String(b).padStart(9));
  const names = new Map();
  for (const m of runText.matchAll(/\b(Object|Array|Math|JSON|Symbol|Number|String|Reflect)\.([a-zA-Z]+)/g)) names.set(m[0], (names.get(m[0]) || 0) + 1);
  console.log('static library names in run code:', [...names].sort().map(([k, v]) => `${k}:${v}`).join(' '));
}
