// lib/18.js: specialisation (Chapter 18). Three parts: a partial evaluator for a small language of functions; merged
// instructions for the compiled Prolog of Chapter 8; JavaScript written for one Datalog program. See lib/18.md.
// Lines ending in //# count or record for the figures; the listings leave them out.
const Spec = (() => {
'use strict';
class Refused extends Error { constructor(msg, line) { super(msg); this.line = line; } }

/* ================================================================== 1. a small language and its partial evaluator */
// A program is a list of functions, and the body of a function is one expression. The syntax is that of JavaScript.
// An expression is { is: 'constant', value } | { is: 'name', name } | { is: 'if', test, yes, no } | { is: 'call', name, parts }
//   | { is: 'field', name, parts: [object] } | { is: '+' (or another sign, or '[]'), parts: [left, right] }.
const SAMPLES = {
  value: { args: { e: '2 * (n + 3 * 4)', env: '{ n: 5 }' }, early: ['e'], text: `
//@region sp_value
const value = (e, env) =>
  e.op === 'number'   ? e.number :
  e.op === 'variable' ? env[e.name] :
  e.op === '+'        ? value(e.left, env) + value(e.right, env) :
                        value(e.left, env) * value(e.right, env);
//@end
` },
  power: { args: { x: '5', n: '3' }, early: ['n'], text: `
//@region sp_power
const power = (x, n) => n === 0 ? 1 : x * power(x, n - 1);
//@end
` },
  add: { args: { x: '0', n: '4' }, early: ['x'], text: '\nconst add = (x, n) => n === 0 ? x : add(x + 1, n - 1);\n' },
  machine: { args: { code: "[{ op: 'add', n: 3 }, { op: 'below', n: 10, to: 0 }, { op: 'stop' }]", p: '0', a: '1' }, early: ['code', 'p'], text: `
//@region sp_machine
const run = (code, p, a) =>
  code[p].op === 'add'   ? run(code, p + 1, a + code[p].n) :
  code[p].op === 'below' ? (a < code[p].n ? run(code, code[p].to, a)
                                          : run(code, p + 1, a)) :
                           a;
//@end
` },
};

const LEVEL = { '===': 1, '!==': 1, '<': 2, '>': 2, '<=': 2, '>=': 2, '+': 3, '-': 3, '*': 4 };
const SIGN = { '===': (a, b) => a === b, '!==': (a, b) => a !== b, '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b, '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '[]': (a, i) => a[i] };

function reader(text) {                        // a small parser; errors carry the line
  const words = [], line = (at) => text.slice(0, at).split('\n').length;
  for (const m of text.matchAll(/\s+|\/\/[^\n]*|(\d+)|('[^'\n]*')|([A-Za-z_]\w*)|(=>|[=!]==|[<>]=?|[-+*?:.,;=(){}[\]])|([^])/g)) { if (m[5]) throw new Refused(`${m[5]} is not part of the small language`, line(m.index)); if (m[1] || m[2] || m[3] || m[4]) words.push({ t: m[0], at: m.index, kind: m[1] ? 'number' : m[2] ? 'text' : m[3] ? 'name' : 'sign' }); }
  let i = 0; const peek = () => words[i]?.t, bad = (what) => { throw new Refused(`${what} expected${words[i] ? `, and ${words[i].t} found` : ' at the end'}`, line(words[i]?.at ?? text.length)); }, eat = (t) => { if (peek() !== t) bad(t); i++; }, name = () => { if (words[i]?.kind !== 'name') bad('a name'); return words[i++].t; };
  const list = (end, item) => { const out = []; while (peek() !== end) { out.push(item()); if (peek() !== end) eat(','); } i++; return out; };
  const first = () => {
    const w = words[i++]; if (!w) { i--; bad('an expression'); } let x;
    if (w.kind === 'number') x = { is: 'constant', value: +w.t }; else if (w.kind === 'text') x = { is: 'constant', value: w.t.slice(1, -1) };
    else if (w.t === '-') { const v = first(); x = v.is === 'constant' ? { is: 'constant', value: -v.value } : { is: '-', parts: [{ is: 'constant', value: 0 }, v] }; }
    else if (w.t === '(') { x = expr(); eat(')'); } else if (w.kind === 'name') { if (peek() === '(') { i++; x = { is: 'call', name: w.t, parts: list(')', expr) }; } else x = { is: 'name', name: w.t }; } else { i--; bad('an expression'); }
    for (;;) if (peek() === '.') { i++; x = { is: 'field', name: name(), parts: [x] }; } else if (peek() === '[') { i++; x = { is: '[]', parts: [x, expr()] }; eat(']'); } else return x;
  };
  const chain = (level) => { let x = level > 4 ? first() : chain(level + 1); while (LEVEL[peek()] === level && words[i].kind === 'sign') { const is = words[i++].t; x = { is, parts: [x, level > 3 ? first() : chain(level + 1)] }; } return x; };
  const expr = () => { const x = chain(1); if (peek() !== '?') return x; i++; const yes = expr(); eat(':'); return { is: 'if', test: x, yes, no: expr() }; };
  const literal = () => { const w = peek(); if (w === '{') { i++; return Object.fromEntries(list('}', () => { const k = name(); eat(':'); return [k, literal()]; })); } if (w === '[') { i++; return list(']', literal); } const x = first(); if (x.is !== 'constant') bad('a value'); return x.value; };
  return { expr, literal, peek, eat, name, list, done: () => { if (words[i]) bad('the end'); } };
}
function parse(text) {                         // name -> { name, params, body }
  const r = reader(text), out = new Map(); while (r.peek() !== undefined) { if (r.peek() === 'const') r.eat('const'); const name = r.name(); r.eat('='); r.eat('('); const params = r.list(')', r.name); r.eat('=>'); const body = r.expr(); if (r.peek() === ';') r.eat(';'); out.set(name, { name, params, body }); }
  if (!out.size) throw new Refused('Write a function, such as f = (x, n) => x + n', 1); return out;
}
const expression = (text) => { const r = reader(text), x = r.expr(); r.done(); return x; };
function tree(text) {                          // '2 * (n + 1)' as the data that `value` works on
  const conv = (x) => x.is === 'constant' && typeof x.value === 'number' ? { op: 'number', number: x.value } : x.is === 'name' ? { op: 'variable', name: x.name } : x.is === '+' || x.is === '*' ? { op: x.is, left: conv(x.parts[0]), right: conv(x.parts[1]) } : (() => { throw new Refused('Here an expression has numbers, variables, + and * only'); })(); return conv(typeof text === 'string' ? expression(text) : text);
}
const literal = (text) => { const r = reader(text), v = r.literal(); r.done(); return v; };

const show = (x, level = 0) => {               // an expression as text, with as few brackets as possible
  if (x.is === 'constant') return typeof x.value === 'string' ? `'${x.value}'` : typeof x.value === 'object' ? JSON.stringify(x.value) : String(x.value); if (x.is === 'name') return x.name; if (x.is === 'call') return `${x.name}(${x.parts.map((p) => show(p)).join(', ')})`;
  if (x.is === 'field') return `${show(x.parts[0], 5)}.${x.name}`; if (x.is === '[]') { const k = x.parts[1]; return show(x.parts[0], 5) + (k.is === 'constant' && /^[a-z]\w*$/i.test(k.value) ? `.${k.value}` : `[${show(k)}]`); }
  const s = x.is === 'if' ? `${show(x.test, 1)} ? ${show(x.yes)} : ${show(x.no)}` : `${show(x.parts[0], LEVEL[x.is])} ${x.is} ${show(x.parts[1], LEVEL[x.is] + 1)}`; return level > (x.is === 'if' ? 0 : LEVEL[x.is]) ? `(${s})` : s;
};
const showFunction = (f) => `const ${f.name} = (${f.params.join(', ')}) => ${show(f.body)};`;

// Run a function on values. A step is a call, a test, the reading of a field, or an operation on two values.
function evaluate(program, name, args, max = 20000) {
  const n = { calls: 0, tests: 0, reads: 0, operations: 0 }; let left = max; const tick = (k) => { n[k]++; if (--left < 0) throw new Refused(`stopped after ${max.toLocaleString('en-US')} steps`); };
  const go = (x, env) => {
    if (x.is === 'constant') return x.value; if (x.is === 'name') { if (!(x.name in env)) throw new Refused(`${x.name} has no value`); return env[x.name]; } if (x.is === 'if') { tick('tests'); return go(go(x.test, env) ? x.yes : x.no, env); } const v = x.parts.map((p) => go(p, env));
    if (x.is === 'call') { tick('calls'); return call(x.name, v); } tick(x.is === 'field' || x.is === '[]' ? 'reads' : 'operations'); return compute(x, v);
  };
  const call = (f, v) => { const d = program.get(f); if (!d) throw new Refused(`there is no function ${f}`); if (d.params.length !== v.length) throw new Refused(`${f} takes ${d.params.length} arguments`); return go(d.body, Object.fromEntries(d.params.map((p, i) => [p, v[i]]))); };
  const value = call(name, args); return { value, ...n, steps: n.calls + n.tests + n.reads + n.operations };
}
function compute(x, v) { if (x.is === 'field' || x.is === '[]') { const o = v[0], k = x.is === 'field' ? x.name : v[1]; if (o === null || typeof o !== 'object' || !(k in o)) throw new Refused(`there is no ${k} in ${JSON.stringify(o)}`); return o[k]; } return SIGN[x.is](...v); }

/* ------------------------------------------------------------------ the partial evaluator */
// specialise(program, name, early): early holds the values of some parameters. The result is a program for the others:
// { functions: [{ name, params, body, of: the known arguments }], text, program, main, cost: steps carried out or written down, trace: the calls }.
const known = (r) => 'now' in r;
const codeOf = (r) => known(r) ? { is: 'constant', value: r.now } : r.later;
const uses = (x, name) => x.is === 'name' ? +(x.name === name) : x.is === 'constant' ? 0 : x.is === 'if' ? uses(x.test, name) + Math.max(uses(x.yes, name), uses(x.no, name)) : x.parts.reduce((n, p) => n + uses(p, name), 0);
function specialise(program, name, early, { max = 4000 } = {}) {
  const versions = new Map(), working = new Set(), trace = []; let cost = 0;

  //@region sp_partial
  function partial(x, given) {     // { now: a value } or { later: an expression }
    if (x.is === 'constant') return { now: x.value };
    if (x.is === 'name') return given[x.name];
    if (++cost > max) endless();                                                                           //#
    if (x.is === 'if') {
      const test = partial(x.test, given);
      if (known(test)) return partial(test.now ? x.yes : x.no, given);   // one way
      const [yes, no] = [x.yes, x.no].map((way) => codeOf(partial(way, given)));
      return { later: { is: 'if', test: test.later, yes, no } };         // both ways
    }
    const parts = x.parts.map((part) => partial(part, given));
    if (x.is === 'call') return partialCall(program.get(x.name), parts);
    if (parts.every(known)) return { now: compute(x, parts.map((r) => r.now)) };
    return { later: { ...x, parts: parts.map(codeOf) } };
  }
  //@end

  const endless = () => { throw new Refused(`no end in sight after ${max.toLocaleString('en-US')} steps: a known argument takes a new value at every call, and nothing that is known ends the calls`); };
  const note = (f, args, how) => trace.push({ f: f.name, args: args.map((a, i) => known(a) ? `${f.params[i]} = ${JSON.stringify(a.now)}` : `${f.params[i]} late`), how });
  //@region sp_call
  function partialCall(f, args) {
    if (!f) throw new Refused('a function is called that the program does not define');                    //#
    if (f.params.length !== args.length) throw new Refused(`${f.name} takes ${f.params.length} arguments`);   //#
    const key = f.name + JSON.stringify(args.map((a) => known(a) ? a.now : null));
    if (working.has(key) || wouldRepeat(f, args)) return callOf(f, args, key);
    if (working.size > 300) endless();                                                                     //#
    note(f, args, 'the body takes the place of the call');                                                 //#
    working.add(key);
    const given = Object.fromEntries(f.params.map((p, i) => [p, args[i]]));
    const result = partial(f.body, given);           // the body in place of the call
    working.delete(key);
    return result;
  }
  //@end

  function callOf(f, args, key) {      // a call of the function for these known arguments, which is made if there is none yet
    if (versions.has(key)) note(f, args, `call of ${versions.get(key).name}`);                             //#
    if (!versions.has(key)) {
      if (versions.size > 40) endless();                                                                   //#
      const late = f.params.filter((p, i) => !known(args[i]));
      const made = { name: `${f.name}_${versions.size + 1}`, params: late };
      made.of = f.params.map((p, i) => known(args[i]) ? [p, args[i].now] : null).filter(Boolean);          //#
      note(f, args, `new function ${made.name}`);                                                          //#
      versions.set(key, made);         // from here on it can be called
      const given = Object.fromEntries(f.params.map((p, i) =>
        [p, known(args[i]) ? args[i] : { later: { is: 'name', name: p } }]));
      working.add(key);
      made.body = codeOf(partial(f.body, given));
      working.delete(key);
    }
    const parts = args.filter((a) => !known(a)).map(codeOf);
    return { later: { is: 'call', name: versions.get(key).name, parts } };
  }
  const wouldRepeat = (f, args) => args.some((a, i) => !known(a) && a.later.is !== 'name' && uses(f.body, f.params[i]) > 1);       // late code for a parameter that is used twice
  const f = program.get(name); if (!f) throw new Refused(`there is no function ${name}`); const args = f.params.map((p) => p in early ? { now: early[p] } : { later: { is: 'name', name: p } });
  callOf(f, args, name + JSON.stringify(args.map((a) => known(a) ? a.now : null))); const functions = tidy([...versions.values()]);
  return { functions, text: functions.map(showFunction).join('\n'), program: new Map(functions.map((q) => [q.name, q])), main: functions[0].name, cost, trace };
}
function tidy(fs) {                            // a version without calls that is used once goes to where it is used
  for (let again = true; again;) { again = false; for (const f of fs.slice(1)) { const calls = (x) => x.is === 'call' ? [x, ...x.parts.flatMap(calls)] : x.is === 'if' ? [x.test, x.yes, x.no].flatMap(calls) : (x.parts || []).flatMap(calls), at = fs.flatMap((g) => calls(g.body)).filter((c) => c.name === f.name); if (at.length !== 1 || calls(f.body).length || at[0].parts.some((p, i) => p.is !== 'name' && p.is !== 'constant' && uses(f.body, f.params[i]) > 1)) continue; const env = Object.fromEntries(f.params.map((p, i) => [p, at[0].parts[i]])), put = (x) => x.is === 'name' ? env[x.name] ?? x : x.is === 'if' ? { ...x, test: put(x.test), yes: put(x.yes), no: put(x.no) } : x.parts ? { ...x, parts: x.parts.map(put) } : x, body = put(f.body), c = at[0]; for (const k of Object.keys(c)) delete c[k]; Object.assign(c, body); fs = fs.filter((g) => g !== f); again = true; break; } }
  return fs;
}

// What specialising `value` for one expression amounts to, written by hand: a compiler for expressions.
//@region sp_compile
function compile(e) {              // the same questions as in value, asked of e only
  if (e.op === 'number') return { now: e.number };
  if (e.op === 'variable') return { later: `env.${e.name}` };
  const a = compile(e.left), b = compile(e.right);
  if (known(a) && known(b))
    return { now: e.op === '+' ? a.now + b.now : a.now * b.now };
  return { later: `(${textOf(a)} ${e.op} ${textOf(b)})` };
}
const textOf = (r) => known(r) ? String(r.now) : r.later;
//@end

// The evaluation of an expression as a list of decisions, one for each node, children first: the reader's version of `specialise`.
function decisions(e, path = '0') {
  if (e.op === 'number') return [{ path, e, now: true, value: e.number, code: String(e.number), why: 'the number stands in the expression' }];
  if (e.op === 'variable') return [{ path, e, now: false, code: `env.${e.name}`, why: 'the value of a variable is in env, and env is not known yet' }];
  const l = decisions(e.left, path + '.0'), r = decisions(e.right, path + '.1'), a = l.at(-1), b = r.at(-1), now = a.now && b.now, value = now ? SIGN[e.op](a.value, b.value) : undefined;
  return [...l, ...r, { path, e, now, value, parts: [a, b], code: now ? String(value) : show(expression(`(${a.code}) ${e.op} (${b.code})`)), why: now ? 'both parts are numbers that are known' : `${a.now ? 'the right' : b.now ? 'the left' : 'each'} part is code, so its value is not known yet` }];
}
const showTree = (e) => show(untree(e)), untree = (e) => e.op === 'number' ? { is: 'constant', value: e.number } : e.op === 'variable' ? { is: 'name', name: e.name } : { is: e.op, parts: [untree(e.left), untree(e.right)] };

/* ================================================================== 2. merged instructions for the compiled Prolog of Chapter 8 */
const E = Engine, W = Wam, opsOf = (name) => name.split('+'), sizeOf = (name) => E.OPERANDS[name].length;
const LEAVES = new Set(['call', 'execute', 'proceed', 'jump', 'fail', 'try', 'retry', 'trust', 'metacall', 'body_goal', 'run_goal', 'stop']);      // they send the machine to another place in the code

// what the unify_ instructions do when the mode is known, without asking for it
const READ = { unify_variable(v) { this.store(v, this.mem.cells[this.s++]); return true; }, unify_value(v) { return this.mem.unify(this.load(v), this.mem.cells[this.s++]); }, unify_constant(c) { const y = this.mem.deref(this.mem.cells[this.s++]); if (Cells.tagOf(y) === Cells.REF) this.mem.bind(y, c); return Cells.tagOf(y) === Cells.REF || y === c; }, unify_void(n) { this.s += n; return true; } };
const WRITE = { unify_variable(v) { this.store(v, W.fresh(this.mem)); return true; }, unify_value(v) { const { mem } = this, top = mem.top, moved = mem.global(this.load(v)); if (mem.top === top) W.push(mem, moved); return true; }, unify_constant(c) { W.push(this.mem, c); return true; }, unify_void(n) { for (; n > 0; n--) W.fresh(this.mem); return true; } };
const isUnify = (op) => op.startsWith('unify_'), opens = (op) => /^(get|put)_(list|structure)$/.test(op);
// a list of names in groups: an instruction that sets the mode, and the unify_ instructions behind it
function groups(names) { const out = []; names.forEach((op, i) => { if (isUnify(op) && i > 0 && (isUnify(names[i - 1]) || opens(names[i - 1]))) out.at(-1).push(op); else out.push([op]); }); return out; }

class Machine extends E.Machine {              // opts.merges: a list of pairs of names, or 'all'
  makeProgram(opts) { this.modeTests = 0; return new Program(opts); }
  step() { const ins = this.code[this.p++], op = ins[0]; this.steps++; try { return this[op](...ins.slice(1)) || this.backtrack(); } catch (e) { return this.trouble(e); } }
}
for (const op of ['unify_variable', 'unify_value', 'unify_constant', 'unify_void']) Machine.prototype[op] = function (x) { this.modeTests = (this.modeTests || 0) + 1; return E.Machine.prototype[op].call(this, x); };

function learn(name) {                         // make the method for a merged instruction, once
  if (Object.hasOwn(Machine.prototype, name)) return name; const names = opsOf(name), proto = Machine.prototype;
  E.OPERANDS[name] = names.map((op) => E.OPERANDS[op]).join('');
  const parts = groups(names).map((g) => { const [first, ...rest] = g; return { first: proto[first], n: sizeOf(first), sure: first.startsWith('put_'), rest: rest.map((op) => ({ read: READ[op], write: WRITE[op], n: sizeOf(op) })) }; });
  proto[name] = function (...v) { let i = 0; for (const { first, n, rest, sure } of parts) { if (!first.apply(this, v.slice(i, i += n))) return false; if (!rest.length) continue; if (!sure) this.modeTests++; const way = this.mode; for (const r of rest) if (!r[way].apply(this, v.slice(i, i += r.n))) return false; } return true; };
  return name;
}
// the text of such a method: what a reader would write by hand; checks/18.js runs it against the method above
function methodText(name) {
  const names = opsOf(name), v = 'abcdefghijklmnopqrs'.split(''); let i = 0; const take = (op) => v.slice(i, i += sizeOf(op)).join(', '), out = [], plain = (op) => `this.${op}(${take(op)})`;
  const gs = groups(names); gs.forEach((g, k) => { const last = k === gs.length - 1, [first, ...rest] = g, call = plain(first); if (!rest.length) { out.push(last ? `  return ${call};` : `  if (!${call}) return false;`); return; } out.push(`  if (!${call}) return false;`); const args = rest.map((op) => take(op)), chain = (w) => rest.map((op, j) => `this.${w}_${op.slice(6)}(${args[j]})`).join(' && '); if (last) out.push("  if (this.mode === 'read')", `    return ${chain('read')};`, `  return ${chain('write')};`); else out.push(`  if (!(this.mode === 'read' ? ${chain('read')}`, `                           : ${chain('write')})) return false;`); });
  return `function (${v.slice(0, i).join(', ')}) {\n${out.join('\n')}\n}`;
}

const targets = (code) => new Set(code.flatMap((ins) => ins.flatMap((v, i) => i > 0 && E.OPERANDS[ins[0]][i - 1] === 'l' ? [v] : [])));
const fits = (code, k, aims) => k + 1 < code.length && !LEAVES.has(opsOf(code[k][0]).at(-1)) && !aims.has(k + 1);          // may instruction k + 1 be merged into instruction k?
//@region sp_merge
function merge(code, wanted) {         // wanted(a, b): shall these two become one?
  const aims = targets(code), out = [], moved = [];
  code.forEach((ins, k) => {
    const last = out.at(-1);
    if (k > 0 && fits(code, k - 1, aims) && wanted(last[0], ins[0])) {
      out[out.length - 1] = join(last, ins);         // moved: old place -> new place
    } else out.push(ins);
    moved[k] = out.length - 1;
  });
  return out.map((ins) => relabel(ins, moved));
}
//@end
const join = (a, b) => Object.assign([learn(`${a[0]}+${b[0]}`), ...a.slice(1), ...b.slice(1)], { from: a.from, live: b.live, arity: a.arity ?? b.arity, head: a.head, part: a.part, parts: [...(a.parts || [a]), ...(b.parts || [b])] });
const relabel = (ins, moved) => { const kinds = E.OPERANDS[ins[0]]; if (!kinds.includes('l')) return ins; return Object.assign(ins.map((v, i) => i > 0 && kinds[i - 1] === 'l' ? moved[v] : v), { from: ins.from, live: ins.live, arity: ins.arity, head: ins.head, part: ins.part, parts: ins.parts }); };
// the merges are carried out in the order in which they were chosen, so a later one may use the result of an earlier one
const mergeAs = (code, merges = []) => merges === 'all' ? merge(code, () => true) : merges.reduce((c, [a, b]) => merge(c, (p, q) => p === a && q === b), code);

class Program extends E.Program {
  link(predicate) { if (!predicate.own && predicate.name !== '$query') for (const c of predicate.clauses) if (c.at === undefined) c.code = mergeAs(c.code, this.opts.merges); super.link(predicate); }
}

function load(source, query, opts = {}) { const r = E.load(source, query, { heap: 1000, stack: 100 }), machine = new Machine(r.system.program, r.goals, { system: r.system, limit: 3e6, heap: 300000, stack: 60000, ...opts }); return { ...r, machine }; }
const textOfAnswers = (r) => Control.write(L.cmp('answer', ...r.machine.values(r.vars)));
// Run a query to its last answer and count: { answers, dispatches, modeTests, ops: [[name, n]], pairs: [[a, b, n]], calls }
function profile(source, query, merges = [], { answers = 200, ...opts } = {}) {
  const r = load(source, query, { merges, ...opts }), m = r.machine, ops = new Map(), pairs = new Map(), aims = targets(m.code); let last = -2; const step = m.step;
  m.step = function () { const p = this.p, op = this.code[p][0]; ops.set(op, (ops.get(op) || 0) + 1); const o = this.program.owner[p]; if (p === last + 1 && o && !o.pred.own && o.pred.name !== '$query' && this.program.owner[last]?.n === o.n && fits(this.code, last, aims)) { const key = `${this.code[last][0]} ${op}`; pairs.set(key, (pairs.get(key) || 0) + 1); } last = p; const ok = step.call(this); return ok; };
  const out = []; while (out.length < answers && m.next()) out.push(textOfAnswers(r)); const by = (a, b) => b.at(-1) - a.at(-1);
  return { answers: out, dispatches: m.steps, modeTests: m.modeTests, calls: m.calls, choices: m.saved, ops: [...ops].sort(by), pairs: [...pairs].map(([k, n]) => [...k.split(' '), n]).sort(by) };
}
//@region sp_choose
function chooseMerges(source, query, n) {   // n times: count, and merge the best pair
  const merges = [], rows = [];
  while (merges.length < n) {
    const { dispatches, pairs } = profile(source, query, merges);
    if (!pairs.length) break;
    const [a, b, count] = pairs[0];              // how often b came right after a
    merges.push([a, b]);
    rows.push({ dispatches, pair: [a, b], count });
  }
  return { merges, rows, after: profile(source, query, merges) };
}
//@end
const showName = (name) => opsOf(name).join(' + ');
function showCode(clause, merges, { numbers = true } = {}) {   // the code of one clause (as text), merged: [[text of each part]]
  const c = typeof clause === 'string' ? E.load(clause).clauses[0] : clause, code = mergeAs(E.compile(c).code, merges), n = (c.head.args || []).length; return code.map((ins) => (ins.parts || [ins]).map((p) => E.showInstruction(p, n)));
}
// one clause as a JavaScript function: `step` specialised for its code. What remains is the work of the instructions
function clauseText(clause, name) {
  const c = typeof clause === 'string' ? E.load(clause).clauses[0] : clause, code = E.compile(c).code, n = (c.head.args || []).length; if (targets(code).size) throw new Refused('This clause has alternatives inside its body, so it would need more than one function.');
  const constant = (v) => Control.write(new E.Areas({ heap: 64, stack: 1 }).read(v)), arg = (ins, v, i) => { const k = E.OPERANDS[ins[0]][i]; return k === 'c' ? constant(v) : k === 'f' ? `${Cells.symbols[Cells.valueOf(v)].name}/${Cells.symbols[Cells.valueOf(v)].arity}` : k === 'p' ? `'${E.predText(v)}'` : k === 'b' ? `${v.name}/${v.arity}` : v; }, calls = code.map((ins) => `m.${ins[0]}(${ins.slice(1).map((v, i) => arg(ins, v, i)).join(', ')})`), lines = ['']; for (const t of calls) { const l = lines.at(-1), next = l ? `${l} && ${t}` : t; if (next.length > 62) lines.push(t); else lines[lines.length - 1] = next; }
  return `function ${name || `${c.head.name}_${n}`}(m) {\n  return ${lines.join('\n      && ')};\n}`;
}

/* ------------------------------------------------------------------ one stage further: get_list A1, unify_variable X4, unify_variable A1 with the methods written out */
const { REF, LIS, tagOf, valueOf } = Cells;
//@region sp_inline
function firstPair(m) {            // for the head argument [H|T], in read mode
  const { cells } = m.mem, { x } = m;
  let c = x[1];
  while (tagOf(c) === REF && cells[valueOf(c)] !== c) c = cells[valueOf(c)];
  if (tagOf(c) !== LIS) return general(m);     // unbound, or something else
  x[4] = cells[valueOf(c)];                    // H
  x[1] = cells[valueOf(c) + 1];                // T
  return true;
}
const general = (m) => m.get_list(1) && m.unify_variable(4) && m.unify_variable(1);
//@end

/* ------------------------------------------------------------------ compiling during the run */
// For every predicate of a run: how many dispatches each of its calls took, with the plain code and with one instruction for each straight piece of code.
function heat(source, query, opts) {
  const one = (merges) => { const r = load(source, query, { merges }), m = r.machine, by = new Map(), get = (p) => { if (!by.has(p.name + '/' + p.arity)) by.set(p.name + '/' + p.arity, { name: `${p.name}/${p.arity}`, size: p.clauses.reduce((n, c) => n + c.code.length, 0) + (p.clauses.length > 1 ? p.clauses.length : 0), calls: [] }); return by.get(p.name + '/' + p.arity); }, enter = m.enter; m.enter = function (p) { if (!p.own && p.name !== '$query' && p.entry !== undefined) get(p).calls.push(0); return enter.call(this, p); };
    const step = m.step, order = []; m.step = function () { const o = this.program.owner[this.p]; if (o && !o.pred.own && o.pred.name !== '$query') { const q = get(o.pred); q.calls[q.calls.length - 1]++; } return step.call(this); }; let n = 0; while (n < (opts?.answers ?? 1) && m.next()) n++; return by; };
  const plain = one([]), fast = one('all'); return [...plain.values()].map((q) => ({ name: q.name, size: q.size, plain: q.calls, fast: fast.get(q.name).calls })).sort((a, b) => b.plain.reduce((x, y) => x + y, 0) - a.plain.reduce((x, y) => x + y, 0));
}
// Total cost if a predicate is compiled when it has been called `after` times (0: before the run, Infinity: never). price: what compiling one instruction costs, in dispatches
function delayed(preds, after, price) {
  const rows = preds.map((q) => { const made = after === 0 || q.plain.length > after, k = made ? Math.min(after, q.plain.length) : q.plain.length; const slow = q.plain.slice(0, k).reduce((a, b) => a + b, 0), fast = made ? q.fast.slice(k).reduce((a, b) => a + b, 0) : 0; return { name: q.name, calls: q.plain.length, made, build: made ? q.size * price : 0, slow, fast }; });
  return { rows, build: rows.reduce((n, q) => n + q.build, 0), run: rows.reduce((n, q) => n + q.slow + q.fast, 0), total: rows.reduce((n, q) => n + q.build + q.slow + q.fast, 0), made: rows.filter((q) => q.made).length };
}

/* ------------------------------------------------------------------ clauses that carry their continuation (BinProlog) */
//@region sp_binary
const withLast = (goal, k) => cmp(goal.name ?? goal.value, ...(goal.args || []), k);

function binary({ head, body }) {  // every goal gets what comes after it as an argument
  const K = mkvar('K');
  if (body.length === 0) return { head: withLast(head, K), body: [cmp('call', K)] };
  const [first, ...rest] = body;
  const after = rest.reduceRight((k, goal) => withLast(goal, k), K);
  return { head: withLast(head, K), body: [withLast(first, after)] };
}
//@end
const { cmp, mkvar, con } = L;
const text = (c) => Control.write(c.head) + (c.body.length ? ' :- ' + c.body.map((g) => Control.write(g)).join(', ') : '') + '.';
function binarise(source) {                    // the text of a whole program; plain goals only
  return E.load(source).clauses.map((c) => { const body = c.body.map(L.deref); for (const g of body) { const key = g.type === 'var' ? 'a variable as a goal' : L.keyOf(g); if (g.type === 'var' || E.BUILTIN.has(key) || ['!/0', ';/2', '->/2', '\\+/1'].includes(key)) throw new Refused(`${key} is left out of this small version: plain goals only`); } return text(binary({ head: c.head, body })); }).join('\n');
}

/* ------------------------------------------------------------------ what a declared mode answers (Mercury) */
// The tests of one use of `append([H|T], L, [H|R])`, instruction by instruction. modes: 'in' (a complete term), 'out' (a place that is filled before anybody reads it), '?' (nothing is known)
const append2 = 'append([H|T], L, [H|R]) :- append(T, L, R).';
function modeTests(modes) {
  const [a, , c] = modes, out = [], q = (ins, text, answer) => out.push({ ins, text, answer });       // answer: why it is known, or null: it has to be asked
  const open = (i, m, name) => { q(`get_list A${i}`, `Is ${name} unbound?`, m === 'in' ? 'no: an input has a value' : m === 'out' ? 'yes: an output is unbound' : null); if (m !== 'out') q(`get_list A${i}`, `Is ${name} a pair?`, null); if (m !== 'in') q(`get_list A${i}`, `Is ${name} older than the choice point?`, m === 'out' ? 'no matter: nobody has read it before' : null); };
  const mode = (ins, m) => q(ins, 'Read or write mode?', m === 'in' ? 'read, since the argument is an input' : m === 'out' ? 'write, since the argument is an output' : null);
  open(1, a, 'A1'); mode('unify_variable X4', a); mode('unify_variable A1', a); open(3, c, 'A3'); mode('unify_value X4', c); if (c !== 'out' && a !== 'out') q('unify_value X4', 'Are the two items equal?', null); mode('unify_variable A3', c); return out;
}

/* ------------------------------------------------------------------ one tree of tests for several clauses (tree-oriented machines) */
// patterns: the first arguments of the clauses. A look asks which name or number stands at one place of the goal's argument.
const at = (t, path) => path.reduce((u, i) => u && u.type === 'cmp' ? L.deref(u.args[i]) : undefined, L.deref(t)), nameAt = (t, path) => { const u = at(t, path); return !u || u.type === 'var' ? undefined : u.type === 'cmp' ? `${u.name}/${u.args.length}` : String(u.value); };
const places = (t, path = []) => { const u = L.deref(t); return u.type === 'var' ? [] : [path, ...(u.args || []).flatMap((a, i) => places(a, [...path, i]))]; };         // where the pattern asks for something, outside in
function clauseByClause(patterns, goal) { const looks = []; for (const [k, p] of patterns.entries()) { let ok = true; for (const w of places(p)) { ok = nameAt(p, w) === nameAt(goal, w); looks.push({ clause: k + 1, path: w, want: nameAt(p, w), ok }); if (!ok) break; } if (ok) return { clause: k + 1, looks }; } return { clause: 0, looks }; }
function testTree(patterns, known = new Map()) {               // { clause } or { path, ways: [[name, tree]], other: tree }
  const left = patterns.map((p, k) => [p, k + 1]).filter(([p]) => places(p).every((w) => !known.has(w.join()) || known.get(w.join()) === nameAt(p, w))); if (!left.length) return { clause: 0 }; const [p, k] = left[0], path = places(p).find((w) => !known.has(w.join())); if (!path) return { clause: k };
  const names = [...new Set(left.map(([q]) => nameAt(q, path)).filter(Boolean))], go = (n) => testTree(patterns, new Map([...known, [path.join(), n]])); return { path, ways: names.map((n) => [n, go(n)]), other: go(null) };
}
function lookTree(tree, goal) { let n = 0; while (tree.ways) { n++; const name = nameAt(goal, tree.path), way = tree.ways.find(([w]) => w === name); tree = way ? way[1] : tree.other; } return { clause: tree.clause, looks: n }; }

/* ================================================================== 3. a program written for one Datalog program */
const D = Datalog, J = Joins;
const count = { asked: 0, rows: 0 };           // asked: looks at the rule, the plan or the version; rows: rows taken in hand
const ask = (n = 1) => { count.asked += n; };

/* the join of §13.2 with a counter: every argument is looked at for every partial match and for every row */
function* ruleJoin(body, sources, env = {}, i = 0) {
  ask(); if (i === body.length) { yield env; return; } const goal = body[i], columns = J.knownColumns(goal, env); ask(goal.args.length);
  for (const row of J.find(sources[i], columns, columns.map((c) => J.valueOf(goal.args[c], env)))) { ask(goal.args.length); count.rows++; const next = D.match(goal, row, env); if (next) yield* ruleJoin(body, sources, next, i + 1); }
}

/* the plan of one version: everything that depends on the rule and the order only */
//@region sp_plan
function planOf(rule, version, order, { index = true } = {}) {
  const at = new Map();            // variable -> [step, column] that gives its value
  const place = (arg) => arg.var ? at.get(arg.var) : { value: arg.value };
  const steps = order.map((i, k) => {
    const goal = rule.body[i], before = new Set(at.keys());
    const step = { rel: goal.rel, from: version[i], find: [], check: [] };
    goal.args.forEach((arg, c) => {
      ask();                                                                                               //#
      const early = !arg.var || before.has(arg.var);
      if (early && index) step.find.push([c, place(arg)]);     // look it up
      else if (early || at.has(arg.var)) step.check.push([c, place(arg)]);  // compare
      else at.set(arg.var, [k, c]);                            // take it from the row
    });
    return step;
  });
  ask(rule.head.args.length);                                                                              //#
  return { steps, rel: rule.head.rel, row: rule.head.args.map(place) };
}
//@end

/* carry a plan out: the general program whose early input is the plan */
//@region sp_follow
function follow(plan, db, rows = [], k = 0) {      // rows: one row for each step so far
  const get = (p) => Array.isArray(p) ? rows[p[0]][p[1]] : p.value;
  ask(); //#
  if (k === plan.steps.length) {
    ask(plan.row.length); //#
    db.get(plan.rel).add(plan.row.map(get));
    return;
  }
  const { rel, from, find, check } = plan.steps[k];
  ask(find.length); //#
  const columns = find.map(([c]) => c), values = find.map(([, p]) => get(p));
  for (const row of J.find(db.get(rel)[from], columns, values)) {
    rows = [...rows.slice(0, k), row];
    count.rows++; ask(check.length); //#
    if (check.every(([c, p]) => get(p) === row[c])) follow(plan, db, rows, k + 1);
  }
}
//@end

/* the same program with the plan known: it returns text where `follow` works on rows */
const LETTER = 'abcdefghijklmnopqrstuvwxyz', RESERVED = /^(new|for|of|in|if|do|let|const|var|this|class|case|else|enum|null|true|false|void|with|while|yield|return|delete|import|export|super|switch|static|throw|try|catch|typeof|default|function|grow|settle|count|each|db|debugger|instanceof|finally|extends|await|eval|arguments|package|public|private|protected|interface|implements|continue|break|[a-z])$/;
const ident = (rel) => RESERVED.test(rel) ? rel + '_' : rel;
//@region sp_write
const cell = (p) =>                // a place as text: [0, 1] is a[1]
  Array.isArray(p) ? `${LETTER[p[0]]}[${p[1]}]` : JSON.stringify(p.value);

function codeFor(plan, indent = '') {
  const lines = [], put = (text, k) => lines.push(indent + '  '.repeat(k) + text);
  plan.steps.forEach(({ rel, from, find, check }, k) => {
    ask(1 + find.length + check.length); //#
    const columns = find.map(([c]) => c).join(', ');
    const values = find.map(([, p]) => cell(p)).join(', ');
    const lookup = find.length ? `.find([${columns}], [${values}])` : '';
    const tests = check.map(([c, p]) => `${cell(p)} === ${LETTER[k]}[${c}]`);
    const test = tests.length ? ` if (${tests.join(' && ')})` : '';
    put(`for (const ${LETTER[k]} of ${ident(rel)}.${from}${lookup})${test}`, k);
  });
  ask(plan.row.length); //#
  put(`${ident(plan.rel)}.add([${plan.row.map(cell).join(', ')}]);`, plan.steps.length);
  return lines;
}
//@end

// sizes: what the planner may assume about each relation, by default the numbers of facts in the program
const sizesOf = (program) => { const n = new Map([...program.arity.keys()].map((r) => [r, 0])); for (const f of program.facts) n.set(f.rel, n.get(f.rel) + 1); for (const r of program.derived) n.set(r, Math.max(n.get(r), 1000)); return n; };
// options: index (true), order: 'planned' | 'as written' | (rule, version) -> positions, sizes
function plansOf(program, { index = true, order = 'planned', sizes = sizesOf(program) } = {}) {
  const orderOf = typeof order === 'function' ? order : order === 'as written' ? (rule) => rule.body.map((_, i) => i) : (rule, version) => J.chooseOrder(rule.body, rule.body.map((g, i) => version[i] === 'delta' ? 1 : sizes.get(g.rel)));
  const has = new Set([...program.input, ...program.facts.map((f) => f.rel)]);
  return D.components(program).map(({ rels, rules }) => {
    // a growing relation without facts is empty in the first pass, and a finished relation has no delta: both are known early
    const make = (rule, version) => { const order = orderOf(rule, version), from = version.map((v, i) => v === 'all' && !rels.includes(rule.body[i].rel) ? 'old' : v); return Object.assign(planOf(rule, from, order, { index }), { rule, version: from, order }); };
    const first = rules.filter((r) => r.body.every((g) => !rels.includes(g.rel) || has.has(g.rel))).map((r) => make(r, r.body.map((g) => 'old'))), loop = rules.flatMap((r) => D.versions(r, rels).map((v) => make(r, v))); return { rels, first, loop };
  });
}
const grow = (...rels) => rels.map((r) => r.advance()).some((grew) => grew);      // end of a round; false if no relation grew
const settle = (...rels) => { while (grow(...rels)); };                           // nothing more will be added: all rows become old rows
// The JavaScript of a whole program: { text, lines: [{ text, plan, step }], groups, tokens, asked }. The function takes the database, grow and settle.
function generate(program, options = {}) {
  const before = count.asked, groups = options.groups || plansOf(program, options), lines = [], put = (text, plan, step) => lines.push({ text, plan, step }); const used = [...new Set(groups.flatMap((g) => [...g.first, ...g.loop]).flatMap((p) => [p.rel, ...p.steps.map((s) => s.rel)]))];
  for (const r of used) put(`const ${ident(r)} = db.get('${r}');`); const write = (plan, indent) => { put(`${indent}// ${plan.rule.text.replace(/\s+/g, ' ')}${indent && plan.steps.length > 1 ? `   the delta in goal ${plan.version.indexOf('delta') + 1}` : ''}`, plan); codeFor(plan, indent).forEach((t, k) => put(t, plan, k)); };
  for (const { rels, first, loop } of groups) { first.forEach((p) => write(p, '')); const call = `grow(${rels.map(ident).join(', ')})`; if (loop.length) { put(`while (${call}) {`); loop.forEach((p) => write(p, '  ')); put('}'); } else put(`settle(${rels.map(ident).join(', ')});`); }
  const text = lines.map((l) => l.text).join('\n'), tokens = (text.replace(/\/\/[^\n]*/g, '').match(/\w+|=>|===|&&|'[^']*'|[^\s\w]/g) || []).length; return { text, lines, groups, tokens, asked: count.asked - before };
}
class Pair extends D.Both { find(columns, values) { return J.find({ parts: this.parts }, columns, values); } }          // two parts that can be asked together
class Growing extends D.Growing { get all() { return new Pair(this.old, this.delta); } }
class Rows extends J.Indexed { find(columns, values) { return this.size ? super.find(columns, values) : []; } empty() { return new Rows(this.arity); } }          // an empty relation is not asked
const database = (program) => new Map([...D.load(program, (name, arity) => new Rows(arity))].map(([name, rows]) => [name, new Growing(rows)]));
const finish = (db) => { for (const g of db.values()) while (g.delta.size || g.next.size) g.advance(); return new Map([...db].map(([name, g]) => [name, g.old])); };
let allowed = null; const canRunText = () => { if (allowed === null) try { allowed = new Function('return 1')() === 1; } catch { allowed = false; } return allowed; };       // some pages forbid programs that are made from text
// Run the program in one of three ways: 'rule' (the join of Chapter 13), 'plan' (follow) or 'code' (generated JavaScript)
// -> { db, lookups, rows, added, asked (during the run), built: { asked, tokens } }. work = lookups + rows + rows handed to add
function run(program, way = 'code', options = {}) {
  const p = typeof program === 'string' ? D.program(program) : program, b0 = count.asked, groups = options.groups || plansOf(p, options), built = { asked: way === 'rule' ? 0 : count.asked - b0, tokens: 0 }; let made = null; if (way === 'code') { made = options.made || generate(p, { groups }); built.asked += made.asked; built.tokens = made.tokens; }
  J.reset(); const a0 = count.asked, r0 = count.rows, db = options.db || database(p); let added = 0; const max = options.max ?? 3e6; for (const g of db.values()) { const add = g.add; g.add = function (row) { if (++added > max) throw new D.Problem('stopped: too many rule matches'); return add.call(this, row); }; }
  const all = options.join || ruleJoin, once = (plan) => { if (way === 'plan') return follow(plan, db); const { rule, order, version } = plan, body = order.map((i) => rule.body[i]); for (const env of options.index === false ? scanJoin(body, order.map((i) => db.get(rule.body[i].rel)[version[i]])) : all(body, order.map((i) => db.get(rule.body[i].rel)[version[i]]))) { ask(rule.head.args.length); db.get(rule.head.rel).add(D.build(rule.head, env)); } };
  if (way === 'code' && canRunText()) counting(made)(db, grow, settle, count, each); else for (const { rels, first, loop } of groups) { first.forEach(once); if (!loop.length) settle(...rels.map((r) => db.get(r))); else while (grow(...rels.map((r) => db.get(r)))) loop.forEach(once); }
  return { db: finish(db), lookups: J.count.lookups, rows: count.rows - r0, added, asked: way === 'code' ? 0 : count.asked - a0, work: J.count.lookups + count.rows - r0 + added, built, made, groups };
}
function* scanJoin(body, sources, env = {}, i = 0) { ask(); if (i === body.length) { yield env; return; } for (const row of sources[i]) { ask(body[i].args.length); count.rows++; const next = D.match(body[i], row, env); if (next) yield* scanJoin(body, sources, next, i + 1); } }
const counting = (made) => new Function('db', 'grow', 'settle', 'count', 'each', made.text.replace(/^(\s*for \(const \w of )(.*?)(\)(?: if \(.*\))?)$/gm, '$1each($2)$3'));       // the same text with a counter in every loop
function* each(rows) { for (const row of rows) { count.rows++; yield row; } }
const callable = (made) => new Function('db', 'grow', 'settle', made.text);                    // as printed

// milliseconds for one f(x) on this machine: the best of a few batches, since clocks in browsers are coarse. prepare makes a fresh x and is not timed
function time(prepare, f, { batch = 20, rounds = 4 } = {}) { const now = () => performance.now(), first = prepare(), t0 = now(); f(first); if (now() - t0 > 15) { batch = 1; rounds = 2; } let best = Infinity; for (let r = 0; r < rounds; r++) { const xs = Array.from({ length: batch }, prepare), t = now(); for (const x of xs) f(x); best = Math.min(best, (now() - t) / batch); } return best; }

return { Refused, SAMPLES, parse, expression, tree, literal, show, showFunction, showTree, untree, evaluate, specialise, compile, textOf, decisions,
  Machine, LEAVES, groups, learn, methodText, merge, mergeAs, targets, load, profile, chooseMerges, showName, showCode, clauseText, opsOf, heat, delayed, binary, binarise, modeTests, firstPair, READ, WRITE, clauseByClause, testTree, lookTree,
  count, ruleJoin, planOf, follow, codeFor, cell, LETTER, sizesOf, plansOf, generate, database, grow, settle, finish, run, canRunText, counting, callable, ident, time };
})();
globalThis.Spec = Spec;
