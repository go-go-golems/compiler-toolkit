// Built-in predicates of apps/prolog beside the same computation in JavaScript, for the review of CTK-PROLOG-003 part A.
// Random terms are sorted, taken apart, copied, grouped and turned into texts and back. One compiled program answers all
// questions of a round, because a program that makes names and calls terms contains the whole library.
// node --conditions=ctk-source --stack-size=4000 12-builtins-beside-javascript.mjs WORKTREE SEED SECONDS [ENGINE…]
import { pathToFileURL } from 'node:url';
const [root, seed = '1', seconds = '60', ...named] = process.argv.slice(2);
const { prolog } = await import(pathToFileURL(`${root}/apps/prolog/src/index.ts`).href);
let state = Number(seed) * 7919 + 17;
const random = n => { state = Math.imul(state ^ state >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((state ^ state >>> 13) >>> 0) % n; };
const pick = xs => xs[random(xs.length)];

// A term: a number, a string for an atom, { v: n } for a variable, or [name, ...arguments]. A list is ['.', x, rest].
const ATOMS = ['a', 'b', 'ab', 'abc', 'B', 'é', '😀', '', '[]', 'zz', 'hello world', '+', "it's"];
const vars = 4, V = n => ({ v: n });
function term(depth, free = true) {
  const k = random(depth > 0 ? 8 : 4);
  if (k === 0) return random(2000) - 1000;
  if (k === 1 && free) return V(random(vars));
  if (k < 4) return pick(ATOMS);
  if (k === 4) return list(Array.from({ length: random(4) }, () => term(depth - 1, free)));
  return [pick(['f', 'g', 'a', '-', 'ab']), ...Array.from({ length: 1 + random(3) }, () => term(depth - 1, free))];
}
const list = (xs, end = '[]') => xs.reduceRight((rest, x) => ['.', x, rest], end);
const quote = s => `'${s.replace(/[\\']/g, c => '\\' + c)}'`;
/** the text of a term without operators, for the program and for comparing */
function show(t) {
  if (typeof t === 'number') return String(t);
  if (typeof t === 'string') return t === '[]' ? '[]' : quote(t);
  if (!Array.isArray(t)) return `V${t.v}`;
  if (t[0] !== '.') return `${quote(t[0])}(${t.slice(1).map(show).join()})`;
  const items = [];
  for (; Array.isArray(t) && t[0] === '.' && t.length === 3; t = t[2]) items.push(show(t[1]));
  return `[${items.join()}${t === '[]' ? '' : '|' + show(t)}]`;
}
/** the same of an answer's term, whose variables are renamed in the order in which they appear */
function read(t, names = new Map()) {
  if (t.type === 'var') { if (!names.has(t.name)) names.set(t.name, names.size); return `_${names.get(t.name)}`; }
  if (t.type === 'con') return typeof t.value === 'number' ? String(t.value) : t.value === '[]' ? '[]' : quote(t.value);
  if (t.name !== '.' || t.args.length !== 2) return `${quote(t.name)}(${t.args.map(x => read(x, names)).join()})`;
  const items = [];
  let rest = t;
  for (; rest.type === 'cmp' && rest.name === '.' && rest.args.length === 2; rest = rest.args[1]) items.push(read(rest.args[0], names));
  return `[${items.join()}${rest.type === 'con' && rest.value === '[]' ? '' : '|' + read(rest, names)}]`;
}
/** what `read` gives for a term of this script */
function plain(t, names = new Map()) {
  if (typeof t === 'number' || typeof t === 'string') return show(t);
  if (!Array.isArray(t)) { if (!names.has(t.v)) names.set(t.v, names.size); return `_${names.get(t.v)}`; }
  if (t[0] !== '.' || t.length !== 3) return `${quote(t[0])}(${t.slice(1).map(x => plain(x, names)).join()})`;
  const items = [];
  for (; Array.isArray(t) && t[0] === '.' && t.length === 3; t = t[2]) items.push(plain(t[1], names));
  return `[${items.join()}${t === '[]' ? '' : '|' + plain(t, names)}]`;
}

// The standard order: variables (here by number, which is the order in which the program makes them), numbers, atoms, structures.
const rank = t => typeof t === 'number' ? 1 : typeof t === 'string' ? 2 : Array.isArray(t) ? 3 : 0;
const text = (a, b) => { const x = [...a].map(c => c.codePointAt(0)), y = [...b].map(c => c.codePointAt(0)); for (let i = 0; i < x.length && i < y.length; i++) if (x[i] !== y[i]) return Math.sign(x[i] - y[i]); return Math.sign(x.length - y.length); };
function order(a, b) {
  const r = rank(a), s = rank(b);
  if (r !== s) return Math.sign(r - s);
  if (r === 0) return Math.sign(a.v - b.v);
  if (r === 1) return Math.sign(a - b);
  if (r === 2) return text(a, b);
  if (a.length !== b.length) return Math.sign(a.length - b.length);
  const n = text(a[0], b[0]);
  if (n) return n;
  for (let i = 1; i < a.length; i++) { const o = order(a[i], b[i]); if (o) return o; }
  return 0;
}
const unique = xs => xs.filter((x, i) => !i || order(xs[i - 1], x) !== 0);
const variables = (t, found = []) => { if (Array.isArray(t)) t.slice(1).forEach(x => variables(x, found)); else if (rank(t) === 0 && !found.some(v => v.v === t.v)) found.push(t); return found; };
const SIGN = { '-1': '<', 0: '=', 1: '>' };
const yes = b => b ? 'yes' : 'no', chars = s => list([...s]), codes = s => list([...s].map(c => c.codePointAt(0)));

/** Each kind gives a goal that ends with a value for R, and the term that R has to be. The variables V0 … V3 are made before the goal runs, in this order. */
const KINDS = {
  compare() { const x = term(3), y = random(4) ? term(3) : x; return [`compare(R, ${show(x)}, ${show(y)})`, SIGN[order(x, y)]]; },
  sort() { const xs = Array.from({ length: random(12) }, () => term(2)); return [`sort(${show(list(xs))}, R)`, list(unique([...xs].sort(order)))]; },
  msort() { const xs = Array.from({ length: random(12) }, () => term(2)); return [`msort(${show(list(xs))}, R)`, list([...xs].sort(order))]; },
  keysort() { const xs = Array.from({ length: random(12) }, (_, i) => ['-', term(1), i]); return [`keysort(${show(list(xs))}, R)`, list([...xs].sort((a, b) => order(a[1], b[1])))]; },
  copy() { const t = term(4); return [`copy_term(${show(t)}, R)`, t]; },
  variables() { const t = term(4); return [`term_variables(${show(t)}, R)`, list(variables(t))]; },
  univ() { const t = term(2); return Array.isArray(t) ? [`${show(t)} =.. R`, list([t[0], ...t.slice(1)])] : KINDS.univ(); },
  rebuild() { const t = term(2); return Array.isArray(t) ? [`T = ${show(t)}, functor(T, N, A), functor(R, N, A), ( between(1, A, I), arg(I, T, X), \\+ arg(I, R, X) -> true ; findall(X, ( between(1, A, I), arg(I, T, X) ), L), S =.. [N|L], copy_term(T, C), copy_term(S, D), \\+ \\+ C = D, R = S ), R = T`, t] : KINDS.rebuild(); },
  chars() { const s = pick(ATOMS) + pick(ATOMS); return [`atom_chars(${quote(s)}, L), atom_chars(A, L), A == ${quote(s)}, atom_codes(A, M), R = L - M`, ['-', chars(s), codes(s)]]; },
  concat() { const s = pick(ATOMS) + pick(ATOMS), all = [...s]; return [`findall(X - Y, atom_concat(X, Y, ${quote(s)}), R)`, list(Array.from({ length: all.length + 1 }, (_, i) => ['-', all.slice(0, i).join(''), all.slice(i).join('')]))]; },
  names() {                                                // a name that the program does not contain is made in two ways, and has to be one name
    const a = pick(ATOMS), b = `x${random(1e6)}`;
    return [`atom_concat(${quote(a)}, ${quote(b)}, X), atom_codes(Y, ${show(codes(a + b))}), ( X == Y -> P = yes ; P = no ), functor(S, X, 3), T =.. [Y, 1, 2, 3], ( S = T -> Q = yes ; Q = no ), R = P - Q`, ['-', 'yes', 'yes']];
  },
  sub() {
    const s = [...pick(ATOMS), ...pick(ATOMS), ...pick(ATOMS)], part = s.slice(random(s.length + 1)).slice(0, random(3)).join(''), n = [...part].length, found = [];
    for (let b = 0; b + n <= s.length; b++) if (s.slice(b, b + n).join('') === part) found.push(['-', b, s.length - b - n]);
    return [`findall(B - A, sub_atom(${quote(s.join(''))}, B, _, A, ${quote(part)}), R)`, list(found)];
  },
  length() { const s = [...pick(ATOMS), ...pick(ATOMS)], n = random(s.length + 1); return [`findall(B - P, sub_atom(${quote(s.join(''))}, B, ${n}, _, P), R)`, list(Array.from({ length: s.length - n + 1 }, (_, b) => ['-', b, s.slice(b, b + n).join('')]))]; },
  number() { const n = random(2 ** 28) - 2 ** 27; return [`number_codes(${n}, L), number_codes(M, L), number_chars(M, C), R = M - C`, ['-', n, chars(String(n))]]; },
  bagof() {
    const rows = Array.from({ length: random(14) }, () => [random(4), pick(['x', 'y', 'z']), random(6)]), groups = new Map();
    for (const [k, a, n] of rows) { const g = `${k} ${a}`; groups.set(g, [...groups.get(g) ?? [], n]); }
    const set = random(2), sorted = [...groups].map(([g, ns]) => { const [k, a] = g.split(' '); return [Number(k), a, set ? [...new Set(ns)].sort((x, y) => x - y) : ns]; }).sort((x, y) => x[0] - y[0] || text(x[1], y[1]));
    return [`findall(k(K, A, L), ${set ? 'setof' : 'bagof'}(N, member(r(K, A, N), ${show(list(rows.map(([k, a, n]) => ['r', k, a, n])))}), L), R)`, list(sorted.map(([k, a, ns]) => ['k', k, a, list(ns)]))];
  },
  hidden() {
    const rows = Array.from({ length: 1 + random(12) }, () => [random(3), random(5)]), groups = new Map();
    for (const [k, n] of rows) groups.set(k, [...groups.get(k) ?? [], n]);
    return [`findall(L, setof(N - K, X ^ member(r(K, N, X), ${show(list(rows.map(([k, n]) => ['r', k, n, 'q'])))}), L), R)`, list([list(unique(rows.map(([k, n]) => ['-', n, k]).sort(order)))])];
  },
  lists() {
    const xs = Array.from({ length: random(7) }, () => random(9)), n = random(8);
    return [`L = ${show(list(xs))}, findall(A - B, append(A, B, L), S), reverse(L, T), sum_list(L, U), ( nth0(${n}, L, E) -> true ; E = none ), ( memberchk(${n}, L) -> M = yes ; M = no ), delete(L, ${n}, D), length(L, N), R = r(S, T, U, E, M, D, N)`,
      ['r', list(Array.from({ length: xs.length + 1 }, (_, i) => ['-', list(xs.slice(0, i)), list(xs.slice(i))])), list([...xs].reverse()), xs.reduce((a, b) => a + b, 0), xs[n] ?? 'none', yes(xs.includes(n)), list(xs.filter(x => x !== n)), xs.length]];
  },
  occurs() { const v = V(random(vars)), t = term(3), inside = Array.isArray(t) && variables(t).some(x => x.v === v.v); return [`( unify_with_occurs_check(${show(v)}, ${show(t)}) -> R = yes ; R = no )`, yes(!inside)]; },
  arithmetic() {
    const x = random(2000) - 1000, y = random(60) - 30 || 7, n = random(12), floor = Math.floor(x / y);
    return [`E = [${x} div ${y}, ${x} mod ${y}, ${x} // ${y}, ${x} rem ${y}, abs(${x}), sign(${x}), min(${x}, ${y}), max(${x}, ${y}), ${x} /\\ ${y}, ${x} \\/ ${y}, xor(${x}, ${y}), \\ ${x}, ${x} >> ${n}, ${x} << ${n}, ${y} ^ 3], findall(V, ( member(F, E), V is F ), R)`,
      list([floor, x - floor * y, Math.trunc(x / y) || 0, x % y || 0, Math.abs(x), Math.sign(x), Math.min(x, y), Math.max(x, y), x & y, x | y, x ^ y, ~x, x >> n, x * 2 ** n, y ** 3])];
  },
};
const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, sideBytes: 1 << 18 };
const HOW = { wasm: { engine: 'wasm', compile: small }, stress: { engine: 'mid', plan: false, compile: { ...small, collect: 'stress' } }, 'wasm-stress': { engine: 'wasm', compile: { ...small, collect: 'stress' } }, native: { engine: 'native' } };
const hows = named.length ? named : ['wasm', 'stress', 'wasm-stress', 'native'];
const count = {}, end = Date.now() + 1000 * Number(seconds);
let bad = 0, rounds = 0;
for (; Date.now() < end; rounds++) {
  const how = hows[rounds % hows.length], kinds = Object.keys(KINDS), rows = Array.from({ length: 60 }, (_, i) => { const kind = kinds[i % kinds.length]; return [kind, ...KINDS[kind]()]; });
  // The variables are made one after the other by v/4, so V0 is the oldest one.
  const program = `v(_, _, _, _).\n${rows.map(([, goal], i) => `row(${i}, V0, V1, V2, V3, R) :- ${goal}.`).join('\n')}\ngo(I, X) :- between(0, ${rows.length - 1}, I), f(V0, V1, V2, V3) = F, F = f(_, _, _, _), catch(( row(I, V0, V1, V2, V3, R) -> X = is(R) ; X = no ), E, X = error(E)).`;
  let got;
  try { got = prolog.open(program, HOW[how]).query('go(I, X)').all(); } catch (e) { console.log(`round ${rounds} on ${how}: ${e.message}`); bad++; continue; }
  rows.forEach(([kind, goal, want], i) => {
    const x = got[i]?.bindings.get('X'), found = x === undefined ? 'nothing' : read(x), right = `${quote('is')}(${plain(want)})`;
    count[kind] = (count[kind] ?? 0) + 1;
    if (found !== right && ++bad <= 12) console.log(`${how}, ${kind}: ${goal}\n  got    ${found}\n  wanted ${right}`);
  });
}
console.log(`seed ${seed}: ${rounds} rounds on ${hows.join(', ')}, ${Object.values(count).reduce((a, b) => a + b, 0)} questions (${Object.entries(count).map(([k, n]) => `${k} ${n}`).join(', ')}): ${bad} differences`);
process.exitCode = bad ? 1 : 0;
