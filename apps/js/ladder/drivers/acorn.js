const acorn = require('acorn');
const ast = acorn.parse('function f(a, b) { return a + b * 2; } const x = [1, "two", f(3, 4)];', { ecmaVersion: 2022 });
const walk = n => n && typeof n.type === 'string' ? n.type + '(' + Object.keys(n).filter(k => k !== 'type' && k !== 'start' && k !== 'end').map(k => Array.isArray(n[k]) ? n[k].map(walk).join(',') : walk(n[k])).filter(Boolean).join(' ') + ')' : '';
console.log(walk(ast));
