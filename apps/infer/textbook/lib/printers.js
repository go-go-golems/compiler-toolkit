// lib/printers.js: a tree of loops as JavaScript, and as a kernel for WebGPU.
const L = require('book:lib/lin'), N = require('book:lib/notation'), { pointers } = require('book:lib/addresses');
const buffers = (k) => [...new Set([k.desc.out, ...(k.desc.sum ? N.reads(k.desc.sum.x) : []).map((e) => e.buf), ...N.reads(k.desc.value).map((e) => e.buf)])];
const SIGN = { add: '+', sub: '-', mul: '*', div: '/' };
//#region jsValue
// values are 32-bit numbers, so every result is rounded with f
const jsValue = (e) => {
  const [a, b] = N.kids(e).map(jsValue);
  switch (e.op) {
    case 'num': return String(e.v);
    case 'local': return e.name;
    case 'load': return `${e.buf}[${jsAt(e)}]`;
    case 'add': case 'sub': case 'mul': case 'div':
      return `f(${a} ${SIGN[e.op]} ${b})`;
    // two signs in a row would be the operator that decrements
    case 'neg': return a[0] === '-' ? `-(${a})` : `-${a}`;
    case 'exp': case 'sqrt': return `f(Math.${e.op}(${a}))`;
    default: return `Math.${e.op}(${b ? `${a}, ${b}` : a})`;
  }
};
//#endregion
const jsIndex = (x) => L.text(x, (v) => { const q = L.ATOMS.get(v); return q ? (q.op === 'div' ? `Math.floor((${jsIndex(q.x)}) / ${q.n})` : `((${jsIndex(q.x)}) % ${q.n})`) : v; }).replace(/\*/g, ' * ');
const jsAt = (a) => (a.ptr ? (a.off ? `${a.ptr} + ${a.off}` : a.ptr) : jsIndex(a.at)), ends = (xs, f, spell) => (xs.length > 1 ? `${f}(${xs.map(spell).join(', ')})` : spell(xs[0]));
function jsBody(body, pad = '  ') {
  return body.map((s) => {
    if (s.s === 'store') return `${pad}${s.buf}[${jsAt(s)}] = ${jsValue(s.value)};\n`; if (s.s === 'let') return `${pad}${s.mutable ? 'let' : 'const'} ${s.name} = ${jsValue(s.value)};\n`; if (s.s === 'acc') return `${pad}${s.name} = f(${s.name} + ${jsValue(s.value)});\n`; if (s.s === 'if') return `${pad}if (${s.all.map((c) => `${jsIndex(c)} >= 0`).join(' && ')}) {\n${jsBody(s.body, pad + '  ')}${pad}}\n`;
    const lo = ends(s.lo, 'Math.max', jsIndex), hi = ends(s.hi, 'Math.min', jsIndex), step = s.step === 1 ? `${s.v}++` : `${s.v} += ${s.step}`, dyn = !(s.lo.length === 1 && L.isConst(s.lo[0]));
    const start = (p) => { const base = p.from ?? jsIndex(p.base), c = p.start; if (!c || (!dyn && !s.lo[0].k * 1)) return base; const add = dyn ? (c === 1 ? s.v : `${c} * ${s.v}`) : String(c * s.lo[0].k); return base === '0' ? add : `${base} + ${add}`; };
    const inits = (s.ptrs || []).map((p) => `${p.name} = ${start(p)}`), bumps = (s.ptrs || []).filter((p) => p.by).map((p) => (p.by === 1 ? `${p.name}++` : `${p.name} += ${p.by}`)); const one = `${pad}for (let ${[`${s.v} = ${lo}`, ...inits].join(', ')}; ${s.v} < ${hi}; ${[step, ...bumps].join(', ')}) {\n`;
    const head = one.length <= 78 ? one : `${pad}for (let ${[`${s.v} = ${lo}`, ...inits].join(`,\n${pad}         `)};\n${pad}     ${s.v} < ${hi};\n${pad}     ${[step, ...bumps].join(', ')}) {\n`; return `${head}${jsBody(s.body, pad + '  ')}${pad}}\n`;
  }).join('');
}
// Math.round goes up from the middle, processors go to the even neighbour
const ROUND = '  const round = (v) => {\n    const r = Math.round(v);\n    return r - v === 0.5 && r % 2 !== 0 ? r - 1 : r;\n  };\n';
const js = (k, { fn = 'kernel', fast = true } = {}) => { const t = fast ? pointers(k) : k, body = jsBody(t.body).replace(/Math\.round\(/g, 'round('); return `function ${fn}(${buffers(k).join(', ')}) {\n${/round\(/.test(body) ? ROUND : ''}${/f\(/.test(body) ? '  const f = Math.fround;\n' : ''}${body}}`; };
const compileJs = (k, o) => new Function(`return ${js(k, o)}`)();
// WGSL: the loops marked :thread, outermost, become the numbers of the threads: the last one is the column, the others the row
const wIndex = (x) => { const s = L.text(x, (v) => { const q = L.ATOMS.get(v); return q ? (q.op === 'div' ? `((${wIndex(q.x)}) / ${q.n})` : `((${wIndex(q.x)}) % ${q.n})`) : v; }).replace(/\*/g, ' * '); return s; };
// a product or quotient right of * or /, or under a sign, needs parentheses: a / (b * c) is not a / b * c
const wGroup = (e, t) => (e.op === 'mul' || e.op === 'div' || t[0] === '-' ? `(${t})` : t);
const wValue = (e) => { const [a, b] = N.kids(e).map(wValue); switch (e.op) { case 'num': return Number.isInteger(e.v) ? `${e.v}.0` : String(e.v); case 'local': return e.name; case 'load': return `${e.buf}[${wIndex(e.at)}]`; case 'add': case 'sub': return `(${a} ${SIGN[e.op]} ${b})`; case 'mul': case 'div': return `${a} ${SIGN[e.op]} ${wGroup(e.b, b)}`; case 'neg': return `-${wGroup(e.a, a)}`; default: return `${e.op}(${b ? `${a}, ${b}` : a})`; } }, bare = (t) => { if (t[0] !== '(' || !t.endsWith(')')) return t; let d = 0; for (let i = 0; i < t.length; i++) { d += t[i] === '(' ? 1 : t[i] === ')' ? -1 : 0; if (!d && i < t.length - 1) return t; } return t.slice(1, -1); };
function wBody(body, pad) {
  return body.map((s) => { if (s.s === 'store') return `${pad}${s.buf}[${wIndex(s.at)}] = ${bare(wValue(s.value))};\n`; if (s.s === 'let') return `${pad}${s.mutable ? 'var' : 'let'} ${s.name} = ${bare(wValue(s.value))};\n`; if (s.s === 'acc') return `${pad}${s.name} += ${bare(wValue(s.value))};\n`; if (s.s === 'if') return `${pad}if (${s.all.map((c) => `${wIndex(c)} >= 0`).join(' && ')}) {\n${wBody(s.body, pad + '  ')}${pad}}\n`; const two = (xs, f) => xs.map(wIndex).reduce((a, b) => `${f}(${a}, ${b})`); return `${pad}for (var ${s.v} = ${two(s.lo, 'max')}; ${s.v} < ${two(s.hi, 'min')}; ${s.step === 1 ? `${s.v}++` : `${s.v} += ${s.step}`}) {\n${wBody(s.body, pad + '  ')}${pad}}\n`; }).join('');
}
function wgsl(k, [WX, WY] = [16, 4]) {
  const threads = []; let body = k.body; while (body.length === 1 && body[0].s === 'for' && body[0].thread) { threads.push(body[0]); body = body[0].body; } if (!threads.length) throw new Error('mark at least one outer loop with :thread'); const size = (s) => s.hi[0].k - s.lo[0].k, x = threads.at(-1), rest = threads.slice(0, -1), rows = rest.reduce((n, s) => n * size(s), 1), bufs = buffers(k); let out = bufs.map((b, i) => `@group(0) @binding(${i}) var<storage, ${i ? 'read' : 'read_write'}> ${b}: array<f32>;\n`).join('');
  const from = (s, t) => `  let ${s.v} = ${s.lo[0].k ? `${t} + ${s.lo[0].k}` : t};\n`; out += `\n@compute @workgroup_size(${rest.length ? `${WX}, ${WY}` : WX * WY})\nfn kernel(@builtin(global_invocation_id) id: vec3u) {\n  if (id.x >= ${size(x)}${rest.length ? ` || id.y >= ${rows}` : ''}) { return; }\n${from(x, 'i32(id.x)')}`; let stride = rows; rest.forEach((s, i) => { stride /= size(s); out += from(s, `i32(id.y)${stride > 1 ? ` / ${stride}` : ''}${i ? ` % ${size(s)}` : ''}`); });
  return { code: out + wBody(body, '  ') + '}\n', groups: rest.length ? [Math.ceil(size(x) / WX), Math.ceil(rows / WY)] : [Math.ceil(size(x) / (WX * WY))], buffers: bufs, out: k.shapes[k.desc.out].reduce((a, b) => a * b, 1) };
}
module.exports = { js, compileJs, wgsl, buffers, jsIndex, jsValue };
