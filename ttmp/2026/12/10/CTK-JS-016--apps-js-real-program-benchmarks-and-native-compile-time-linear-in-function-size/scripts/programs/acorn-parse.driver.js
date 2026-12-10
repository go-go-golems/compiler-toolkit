// acorn-parse: acorn parses INPUT (a real file's text, put before the bundle as a constant) N times; the checksum is
// the number of nodes of each type in the last tree, as one line, and the tree's end offset.
const acorn = require('acorn');
let ast = null;
for (let i = 0; i < N; i++) ast = acorn.parse(INPUT, { ecmaVersion: 2022, sourceType: 'script' });
const counts = {};
const visit = n => {
  if (!n || typeof n.type !== 'string') return;
  counts[n.type] = (counts[n.type] || 0) + 1;
  for (const k in n) {
    const x = n[k];
    if (Array.isArray(x)) for (const y of x) visit(y);
    else if (x && typeof x === 'object') visit(x);
  }
};
visit(ast);
console.log(ast.end, Object.keys(counts).sort().map(k => k + ':' + counts[k]).join(' '));
