// The memory contents and answers that the guide and the report quote.
// From apps/prolog: node --conditions=ctk-source --stack-size=4000 <this file>
const app = new URL('../../../../../../apps/prolog/', import.meta.url).href;
const { engines, prolog, write } = await import(app + 'src/index.ts'), { SYM, TEXT } = await import(app + 'src/names.ts');
const name = codes => codes.map(c => String.fromCodePoint(c)).join('');

function tables(c, e, title, from = 0) {
  const m = e.memory(), at = c.at, word = a => m.getUint32(a, true), end = word(at.nextRow), row = a => a ? `row ${(a - at.symbols) / SYM.size}` : '-';
  const text = a => name(Array.from({ length: word(a + TEXT.length) }, (_, i) => word(a + TEXT.chars + 4 * i)));
  console.log(`\n${title}: ${(end - at.symbols) / SYM.size} rows, ${word(at.nextText) - at.records} bytes of text`);
  for (let r = at.symbols + from * SYM.size; r < end; r += SYM.size) {
    const cell = word(r + SYM.cell), atom = word(r + SYM.name), own = at.symbols + (atom >>> 4) * SYM.size, functor = (cell & 15) === 0b1011 && r !== own;
    console.log(` ${row(r).padEnd(8)} slot ${String(word(r + SYM.slot)).padEnd(4)} name ${row(own).padEnd(8)} next ${row(word(r + SYM.next)).padEnd(8)} ${functor ? `functor ${text(word(own + SYM.cell))}/${cell >>> 4 & 255}` : `text at ${cell - at.records}: ${text(cell)}`}`);
  }
}
const slotNames = (c, wanted) => wanted.map(w => `${w}: slot ${c.names.functions.indexOf(w)}`).join(', ');

console.log('== a name that is made while the program runs');
{
  const c = prolog.open("word(tea, 1).").compile("atom_chars(X, [n, e, w]), atom_concat(n, ew, Y), X == Y, functor(T, X, 2)"), e = engines.wasm(c.program, c.at.end);
  const m = e.memory(), before = (m.getUint32(c.at.nextRow, true) - c.at.symbols) / SYM.size;
  tables(c, e, 'before', Math.max(0, before - 3));
  console.log('result of start:', e.start());
  const dv = e.memory();
  console.log('answer:', c.query.map((v, i) => `${v.name} = ${write(c.symbols.read(dv, c.at.heap + 4 * i))}`).join(', '));
  tables(c, e, 'behind it', before);
}

console.log('\n== the pauses of a run that writes');
{
  const c = prolog.open("t(X) :- write(a), ( X = 1 ; X = 2 ), write(f(X)), X > 1, nl, X > 5.").compile('t(X)'), e = engines.wasm(c.program, c.at.end);
  for (let r = e.start(), what = 'start'; ; ) {
    const m = e.memory(), read = a => c.symbols.read(m, m.getInt32(a, true));
    console.log(`${what} -> ${r}${r === 3 ? `   ${write(read(c.at.args))} ${JSON.stringify(write(read(c.at.args + 4)))}` : ''}`);
    if (!r) break;
    if (r === 3) { r = e.resume(); what = 'resume'; } else { r = e.redo(); what = 'redo'; }
  }
}

console.log('\n== answers');
for (const [goal, program = ''] of [
  ['X = f(A, B), Y = f(B, A), compare(O, X, Y)'], ['msort([b, 2, f(a), X, "a", 1, g(a, b), a], L)'], ['bagof(X, word(X, N), L)', 'word(tea, 1). word(bob, 2). word(milk, 1).'], ['setof(N-X, word(X, N), L)', 'word(tea, 1). word(bob, 2). word(milk, 1).'],
  ['atom_codes(P, "word"), call(P, X, 2)', 'word(tea, 1). word(bob, 2). :- set_prolog_flag(double_quotes, codes).'], ["atom_chars(P, [w, o, r, d]), call(P, X, 2)", 'word(tea, 1). word(bob, 2).'],
  ['X = 7 mod -2, Y is X, Z is 7 rem -2, D is -7 // 2, F is -7 div 2'], ['unify_with_occurs_check(X, f(X))'], ['atom_length(X, N)'], ['functor(T, f, 256)'],
]) {
  try { console.log(goal, ' -> ', prolog.open(program).query(goal).all(5).map(String).join(' ; ') || 'no'); } catch (x) { console.log(goal, ' -> ', x.message); }
}

console.log('\n== times on WebAssembly, ms, the best of 3, without compiling');
const L = 'list(0, []) :- !. list(N, [N|T]) :- M is N - 1, list(M, T). mixed(0, _, []) :- !. mixed(N, S, [R|T]) :- R is (S * 73 + 41) mod 99991, M is N - 1, mixed(M, R, T). names(0) :- !. names(N) :- number_codes(N, L), atom_codes(_, [0\'x|L]), M is N - 1, names(M). many(0) :- !. many(N) :- atom_chars(tea, _), M is N - 1, many(M). ';
for (const goal of ['mixed(100000, 1, L)', 'mixed(100000, 1, L), msort(L, _)', 'mixed(100000, 1, L), sort(L, _)', 'names(10000)', 'names(50000)', 'many(100000)', 'list(100000, L), length(L, _)', 'findall(X, between(1, 100000, X), _)']) {
  const c = prolog.open(L, { compile: { textBytes: 1 << 23, symbolBytes: 1 << 22 } }).compile(goal + ', fail'); const { optimize } = await import(app + 'src/index.ts'); optimize(c);
  let best = Infinity;
  for (let i = 0; i < 3; i++) { const e = engines.wasm(c.program, c.at.end), t = performance.now(), r = e.start(); best = Math.min(best, performance.now() - t); if (r) throw Error(`${goal}: ${r}`); }
  console.log(` ${goal}: ${best.toFixed(1)}`);
}
