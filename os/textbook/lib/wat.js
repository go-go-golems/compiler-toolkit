// lib/wat.js — the book's assembler: a subset of the WebAssembly text format (WAT) to a binary module.
//
// The subset is what Part I's programs use: i32 values only; func imports; one memory; mutable or immutable
// i32 globals; active data segments; exports of functions, memory and globals; a start function; and the flat
// (unfolded) instruction syntax, with $names or numbers for locals, functions, globals and labels.
// The check scripts assemble every program in the book with this file and with wabt and require identical bytes.
//
//   const { wat } = require('book:lib/wat');
//   const bytes = wat('(module (func (export "f") (result i32) i32.const 42))');   // a Uint8Array
//   const { bytes, map } = wat.withMap(src);   // map: the byte range of every section and of every instruction

const OPS = {
  unreachable: 0x00, nop: 0x01, block: 0x02, loop: 0x03, if: 0x04, else: 0x05, end: 0x0b, br: 0x0c, br_if: 0x0d,
  return: 0x0f, call: 0x10, drop: 0x1a, select: 0x1b,
  'local.get': 0x20, 'local.set': 0x21, 'local.tee': 0x22, 'global.get': 0x23, 'global.set': 0x24,
  'i32.load': 0x28, 'i32.load8_s': 0x2c, 'i32.load8_u': 0x2d, 'i32.load16_s': 0x2e, 'i32.load16_u': 0x2f,
  'i32.store': 0x36, 'i32.store8': 0x3a, 'i32.store16': 0x3b, 'memory.size': 0x3f, 'memory.grow': 0x40,
  'i32.const': 0x41, 'i32.eqz': 0x45, 'i32.eq': 0x46, 'i32.ne': 0x47, 'i32.lt_s': 0x48, 'i32.lt_u': 0x49,
  'i32.gt_s': 0x4a, 'i32.gt_u': 0x4b, 'i32.le_s': 0x4c, 'i32.le_u': 0x4d, 'i32.ge_s': 0x4e, 'i32.ge_u': 0x4f,
  'i32.clz': 0x67, 'i32.ctz': 0x68, 'i32.popcnt': 0x69, 'i32.add': 0x6a, 'i32.sub': 0x6b, 'i32.mul': 0x6c,
  'i32.div_s': 0x6d, 'i32.div_u': 0x6e, 'i32.rem_s': 0x6f, 'i32.rem_u': 0x70, 'i32.and': 0x71, 'i32.or': 0x72,
  'i32.xor': 0x73, 'i32.shl': 0x74, 'i32.shr_s': 0x75, 'i32.shr_u': 0x76, 'i32.rotl': 0x77, 'i32.rotr': 0x78,
};
const NATURAL = { 'i32.load': 2, 'i32.load8_s': 0, 'i32.load8_u': 0, 'i32.load16_s': 1, 'i32.load16_u': 1, 'i32.store': 2, 'i32.store8': 0, 'i32.store16': 1 };
const VALTYPE = { i32: 0x7f };
const SECTION = { type: 1, import: 2, function: 3, memory: 5, global: 6, export: 7, start: 8, code: 10, data: 11 };

/* ---------- reading the text ---------- */
function tokenize(src) {
  const toks = []; let i = 0, line = 1;
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (src.startsWith(';;', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (src.startsWith('(;', i)) { const j = src.indexOf(';)', i); if (j < 0) throw new SyntaxError(`line ${line}: unclosed block comment`); line += src.slice(i, j).split('\n').length - 1; i = j + 2; continue; }
    if (c === '(' || c === ')') { toks.push({ t: c, line }); i++; continue; }
    if (c === '"') {
      const bytes = []; i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\\') {
          const n = src[i + 1];
          const esc = { n: 10, t: 9, r: 13, '"': 34, "'": 39, '\\': 92 };
          if (n in esc) { bytes.push(esc[n]); i += 2; }
          else if (/[0-9a-fA-F]{2}/.test(src.slice(i + 1, i + 3))) { bytes.push(parseInt(src.slice(i + 1, i + 3), 16)); i += 3; }
          else throw new SyntaxError(`line ${line}: unknown escape \\${n}`);
        } else { for (const b of new TextEncoder().encode(src[i])) bytes.push(b); i++; }
      }
      if (src[i] !== '"') throw new SyntaxError(`line ${line}: unclosed string`);
      i++; toks.push({ t: 'str', v: bytes, line }); continue;
    }
    let j = i; while (j < src.length && !/[\s()";]/.test(src[j])) j++;
    toks.push({ t: 'atom', v: src.slice(i, j), line }); i = j;
  }
  return toks;
}
function parse(toks) {                       // tokens to nested lists; atoms keep their line
  let k = 0;
  function node() {
    const tk = toks[k++];
    if (tk.t !== '(') return tk;
    const list = []; list.line = tk.line;
    while (k < toks.length && toks[k].t !== ')') list.push(node());
    if (k >= toks.length) throw new SyntaxError(`line ${tk.line}: unbalanced parenthesis`);
    k++; return list;
  }
  const n = node(); if (k !== toks.length) throw new SyntaxError(`line ${toks[k].line}: text after the module`);
  return n;
}
const isList = (x) => Array.isArray(x);
const head = (x) => isList(x) && x[0] && x[0].t === 'atom' ? x[0].v : null;
const atom = (x) => x && x.t === 'atom' ? x.v : null;

/* ---------- writing bytes ---------- */
function uleb(n) { const out = []; n >>>= 0; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n); return out; }
function sleb(n) { const out = []; n |= 0; while (true) { const b = n & 0x7f; n >>= 7; if ((n === 0 && !(b & 0x40)) || (n === -1 && (b & 0x40))) { out.push(b); return out; } out.push(b | 0x80); } }
const name = (bytes) => [...uleb(bytes.length), ...bytes];
const utf8 = (s) => [...new TextEncoder().encode(s)];
function parseInt32(s, line) {
  const t = s.replace(/_/g, ''); let v;
  if (/^[+-]?0x[0-9a-f]+$/i.test(t)) v = parseInt(t, 16); else if (/^[+-]?\d+$/.test(t)) v = parseInt(t, 10); else throw new SyntaxError(`line ${line}: "${s}" is not an integer`);
  if (v < -2147483648 || v > 4294967295) throw new SyntaxError(`line ${line}: ${s} does not fit in 32 bits`);
  return v | 0;
}

function assemble(src) {
  const tree = parse(tokenize(src));
  if (head(tree) !== 'module') throw new SyntaxError('the text must be one (module …)');
  const fields = tree.slice(1).filter((f) => !(f.t === 'atom' && /^\$/.test(f.v)));
  const types = [], typeKey = new Map();
  const typeOf = (params, results) => { const k = params.join() + '>' + results.join(); if (!typeKey.has(k)) { typeKey.set(k, types.length); types.push({ params, results }); } return typeKey.get(k); };
  const imports = [], funcs = [], globals = [], exportsList = [], datas = []; let memory = null, start = null;
  const funcNames = new Map(), globalNames = new Map();

  function sig(list) {                       // (param …) (result …) (local …) items of a func or import
    const params = [], pnames = [], results = [], locals = [], lnames = [];
    for (const x of list) {
      const h = head(x);
      if (h === 'param' || h === 'local') {
        const rest = x.slice(1); const ts = h === 'param' ? params : locals, ns = h === 'param' ? pnames : lnames;
        if (rest[0] && /^\$/.test(atom(rest[0]))) { ns.push(atom(rest[0])); ts.push(atom(rest[1])); }
        else for (const r of rest) { ns.push(null); ts.push(atom(r)); }
      } else if (h === 'result') for (const r of x.slice(1)) results.push(atom(r));
    }
    for (const t of [...params, ...results, ...locals]) if (!(t in VALTYPE)) throw new SyntaxError(`line ${list.line || '?'}: type ${t} is outside the book's subset (i32 only)`);
    return { params, pnames, results, locals, lnames };
  }
  // first pass: declarations, so that calls can refer to functions defined later
  for (const f of fields) {
    const h = head(f);
    if (h === 'import') {
      const mod = String.fromCharCode(...f[1].v), nm = String.fromCharCode(...f[2].v), desc = f[3];
      if (head(desc) !== 'func') throw new SyntaxError(`line ${f.line}: only function imports are in the subset`);
      const id = /^\$/.test(atom(desc[1])) ? atom(desc[1]) : null;
      const s = sig(desc.slice(1));
      if (id) funcNames.set(id, imports.length);
      imports.push({ module: mod, name: nm, type: typeOf(s.params, s.results), id, line: f.line });
    }
  }
  for (const f of fields) if (head(f) === 'func') {
    const id = /^\$/.test(atom(f[1])) ? atom(f[1]) : null;
    if (id) funcNames.set(id, imports.length + funcs.length);
    const leading = []; for (const x of f.slice(id ? 2 : 1)) { if (!isList(x)) break; leading.push(x); }   // (export) (param) (result) (local), before the first instruction
    const s = sig(leading);
    funcs.push({ id, node: f, ...s, type: typeOf(s.params, s.results) });
  }
  for (const f of fields) if (head(f) === 'global') {
    const id = /^\$/.test(atom(f[1])) ? atom(f[1]) : null;
    if (id) globalNames.set(id, globals.length);
    const rest = f.slice(id ? 2 : 1).filter((x) => head(x) !== 'export');
    const ty = rest[0], mut = head(ty) === 'mut', vt = mut ? atom(ty[1]) : atom(ty);
    if (vt !== 'i32') throw new SyntaxError(`line ${f.line}: globals are i32 in the subset`);
    const init = rest[1]; if (head(init) !== 'i32.const') throw new SyntaxError(`line ${f.line}: a global starts at an (i32.const …)`);
    globals.push({ id, mut, init: parseInt32(atom(init[1]), f.line), node: f });
  }
  const resolve = (tbl, x, what, line) => { const a = atom(x); if (/^\$/.test(a)) { if (!tbl.has(a)) throw new SyntaxError(`line ${line}: unknown ${what} ${a}`); return tbl.get(a); } return parseInt32(a, line) >>> 0; };
  // second pass: everything in textual order (exports keep the order in which they are written)
  for (const f of fields) {
    const h = head(f);
    if (h === 'func' || h === 'global' || h === 'memory') for (const x of f) if (head(x) === 'export') {
      const index = h === 'func' ? funcNames.get(atom(f[1])) ?? imports.length + funcs.findIndex((g) => g.node === f) : h === 'global' ? globals.findIndex((g) => g.node === f) : 0;
      exportsList.push({ name: utf8(String.fromCharCode(...x[1].v)), kind: { func: 0, memory: 2, global: 3 }[h], index });
    }
    if (h === 'memory') {
      const nums = f.slice(1).filter((x) => x.t === 'atom' && !/^\$/.test(x.v)).map((x) => parseInt32(x.v, f.line));
      memory = { min: nums[0], max: nums[1] };
    } else if (h === 'export') {
      const d = f[2], k = head(d);
      const index = k === 'func' ? resolve(funcNames, d[1], 'function', f.line) : k === 'global' ? resolve(globalNames, d[1], 'global', f.line) : 0;
      exportsList.push({ name: utf8(String.fromCharCode(...f[1].v)), kind: { func: 0, memory: 2, global: 3 }[k], index });
    } else if (h === 'start') start = resolve(funcNames, f[1], 'function', f.line);
    else if (h === 'data') {
      const rest = f.slice(1).filter((x) => !(x.t === 'atom' && /^\$/.test(x.v)));
      const off = rest[0]; if (head(off) !== 'i32.const') throw new SyntaxError(`line ${f.line}: a data segment starts at an (i32.const …)`);
      datas.push({ offset: parseInt32(atom(off[1]), f.line), bytes: rest.slice(1).flatMap((s) => s.v) });
    }
  }

  function body(fn) {                         // the instructions of one function, flat form
    const locals = new Map(); [...fn.pnames, ...fn.lnames].forEach((n, i) => { if (n) locals.set(n, i); });
    const items = fn.node.slice(1).filter((x) => !isList(x) && !(x.t === 'atom' && /^\$/.test(x.v) && x === fn.node[1]));
    const code = [], marks = [], labels = [];
    let k = 0;
    const next = () => items[k++];
    while (k < items.length) {
      const tk = next(), op = atom(tk), at = code.length;
      if (!(op in OPS)) throw new SyntaxError(`line ${tk.line}: unknown or unsupported instruction ${op}`);
      code.push(OPS[op]);
      if (op === 'block' || op === 'loop' || op === 'if') {
        let label = null; if (items[k] && /^\$/.test(atom(items[k]))) label = atom(next());
        labels.push(label);
        // a (result i32) is a list node in the function's children: find it right after this token in the original node
        const orig = fn.node, pos = orig.indexOf(tk);
        let bt = 0x40; const after = orig[pos + 1 + (label ? 1 : 0)];
        if (isList(after) && head(after) === 'result') { bt = VALTYPE[atom(after[1])]; }
        code.push(bt);
      } else if (op === 'end') { labels.pop(); }
      else if (op === 'br' || op === 'br_if') {
        const t = next(), a = atom(t); let depth;
        if (/^\$/.test(a)) { depth = labels.length - 1 - labels.lastIndexOf(a); if (labels.lastIndexOf(a) < 0) throw new SyntaxError(`line ${t.line}: unknown label ${a}`); }
        else depth = parseInt32(a, t.line);
        code.push(...uleb(depth));
      } else if (op === 'call') code.push(...uleb(resolve(funcNames, next(), 'function', tk.line)));
      else if (op.startsWith('local.')) { const t = next(); code.push(...uleb(/^\$/.test(atom(t)) ? (locals.has(atom(t)) ? locals.get(atom(t)) : (() => { throw new SyntaxError(`line ${t.line}: unknown local ${atom(t)}`); })()) : parseInt32(atom(t), t.line))); }
      else if (op.startsWith('global.')) code.push(...uleb(resolve(globalNames, next(), 'global', tk.line)));
      else if (op === 'i32.const') { const t = next(); code.push(...sleb(parseInt32(atom(t), t.line))); }
      else if (op in NATURAL) {
        let align = NATURAL[op], offset = 0;
        while (items[k] && /^(offset|align)=/.test(atom(items[k]))) { const [kk, v] = atom(next()).split('='); if (kk === 'offset') offset = parseInt32(v, tk.line) >>> 0; else align = Math.log2(parseInt32(v, tk.line)); }
        code.push(...uleb(align), ...uleb(offset));
      } else if (op === 'memory.size' || op === 'memory.grow') code.push(0);
      marks.push({ op, at, end: code.length, line: tk.line });
    }
    code.push(OPS.end);
    // local declarations, consecutive runs of one type
    const decl = []; for (const t of fn.locals) { const last = decl[decl.length - 1]; if (last && last.t === t) last.n++; else decl.push({ t, n: 1 }); }
    const pre = [...uleb(decl.length), ...decl.flatMap((d) => [...uleb(d.n), VALTYPE[d.t]])];
    return { bytes: [...pre, ...code], marks: marks.map((m) => ({ ...m, at: m.at + pre.length, end: m.end + pre.length })), pre: pre.length };
  }

  const out = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00], map = { sections: [], funcs: [] };
  const section = (id, content, extra) => { const start = out.length; out.push(id, ...uleb(content.length)); const bodyAt = out.length; out.push(...content); map.sections.push({ id, name: Object.keys(SECTION).find((k) => SECTION[k] === id), start, bodyAt, end: out.length, ...extra }); return bodyAt; };
  if (types.length) section(SECTION.type, [...uleb(types.length), ...types.flatMap((t) => [0x60, ...uleb(t.params.length), ...t.params.map((p) => VALTYPE[p]), ...uleb(t.results.length), ...t.results.map((r) => VALTYPE[r])])]);
  if (imports.length) section(SECTION.import, [...uleb(imports.length), ...imports.flatMap((im) => [...name(utf8(im.module)), ...name(utf8(im.name)), 0x00, ...uleb(im.type)])]);
  if (funcs.length) section(SECTION.function, [...uleb(funcs.length), ...funcs.flatMap((f) => uleb(f.type))]);
  if (memory) section(SECTION.memory, [1, ...(memory.max === undefined ? [0, ...uleb(memory.min)] : [1, ...uleb(memory.min), ...uleb(memory.max)])]);
  if (globals.length) section(SECTION.global, [...uleb(globals.length), ...globals.flatMap((g) => [0x7f, g.mut ? 1 : 0, 0x41, ...sleb(g.init), 0x0b])]);
  if (exportsList.length) section(SECTION.export, [...uleb(exportsList.length), ...exportsList.flatMap((e) => [...name(e.name), e.kind, ...uleb(e.index)])]);
  if (start !== null) section(SECTION.start, uleb(start));
  if (funcs.length) {
    const bodies = funcs.map(body), content = [...uleb(funcs.length)], rel = [];
    for (const b of bodies) { const sz = uleb(b.bytes.length); rel.push(content.length + sz.length); content.push(...sz, ...b.bytes); }
    const bodyAt = section(SECTION.code, content);
    bodies.forEach((b, i) => map.funcs.push({ index: imports.length + i, id: funcs[i].id, at: bodyAt + rel[i], end: bodyAt + rel[i] + b.bytes.length, instrs: b.marks.map((m) => ({ ...m, at: bodyAt + rel[i] + m.at, end: bodyAt + rel[i] + m.end })) }));
  }
  if (datas.length) section(SECTION.data, [...uleb(datas.length), ...datas.flatMap((d) => [0x00, 0x41, ...sleb(d.offset), 0x0b, ...uleb(d.bytes.length), ...d.bytes])]);
  map.imports = imports.map((im) => ({ module: im.module, name: im.name, id: im.id }));
  map.names = Object.fromEntries([...funcNames].map(([k, v]) => [v, k]));
  return { bytes: new Uint8Array(out), map };
}

function wat(src) { return assemble(src).bytes; }
wat.withMap = assemble;
wat.uleb = uleb; wat.sleb = sleb; wat.OPS = OPS;
module.exports = { wat, uleb, sleb, OPS };
