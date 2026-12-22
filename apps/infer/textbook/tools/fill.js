// tools/fill.js: numbers in the text that come from measurements. {{ms(loops.net.plain)}} is replaced when the book is built,
// so that better measurements only need the scripts in measure/ to be run again.
const path = require('path');
const num = (x, d) => (d === undefined ? (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)) : x.toFixed(d)).replace(/\B(?=(\d{3})+(?!\d)(?<!\.\d*))/g, ',');
const F = { n: num, ms: (x, d) => `${num(x, d)} ms`, us: (x, d) => `${num(x, d)} µs`, gf: (x) => x.toFixed(1), times: (a, b) => { const q = a / b; return q >= 10 ? q.toFixed(0) : q.toFixed(1); }, pct: (x) => `${Math.round(100 * x)} %`, choices: (r, n = 4) => r.names.slice(0, n).map(([k, c]) => `${k} (${c})`).join(', ') + (r.names.length > n ? ', …' : ''), kb: (x) => `${Math.round(x / 1024)} KB` };
function fill(md) { const file = path.join(__dirname, '../lib/measured.js'); delete require.cache[file]; const M = require(file), names = [...Object.keys(F), ...Object.keys(M)], vals = [...Object.values(F), ...Object.values(M)]; return md.replace(/\{\{([^{}]+)\}\}/g, (_, e) => { const v = new Function(...names, `return (${e});`)(...vals); if (v === undefined || /NaN|undefined/.test(String(v))) throw new Error(`no measurement for {{${e}}}`); return String(v); }); }
module.exports = { fill };
