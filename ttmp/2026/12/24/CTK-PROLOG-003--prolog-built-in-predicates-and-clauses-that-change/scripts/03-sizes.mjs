// What a program pays for the predicates that it can reach: predicates, bytes of Wasm, milliseconds to compile and to optimize.
// From apps/prolog: node --conditions=ctk-source --stack-size=4000 <this file>
const app = new URL('../../../../../../apps/prolog/', import.meta.url).href;
const { engines, optimize, prolog } = await import(app + 'src/index.ts'), { PROGRAMS } = await import(app + 'bench/programs.mjs');
const { wasmBinary } = await import('@go-go-golems/ctk-backend/wasm');
const WORDS = 'word(tea, 1). word(bob, 2).';
const rows = [
  ['nrev', PROGRAMS.nrev.p, PROGRAMS.nrev.q],
  ['a goal that is a term', WORDS, 'G = word(X, 2), G'],
  ['atom_length/2', WORDS, 'atom_length(abc, N)'],
  ['sort/2', WORDS, 'sort([b, a], L)'],
  ['write/1', WORDS, 'write(a)'],
  ['names are made, no goal is a term', WORDS, 'atom_codes(A, [0\'a])'],
  ['names are made, and a goal is a term', WORDS, 'atom_codes(A, [0\'w, 0\'o, 0\'r, 0\'d]), call(A, X, 2)'],
];
const median = xs => xs.sort((a, b) => a - b)[xs.length >> 1];
console.log('| Program and query | Functions | Wasm bytes | Optimized | Compile, ms | Optimize, ms | Instantiate, ms |\n|---|---:|---:|---:|---:|---:|---:|');
for (const [what, program, goal] of rows) {
  const p = prolog.open(program), times = [[], [], []];
  let functions, plain, small;
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now(), c = p.compile(goal), t1 = performance.now();
    functions = c.names.functions.length; plain ??= wasmBinary(c.program).length;
    const t2 = performance.now(); optimize(c); const t3 = performance.now(); small = wasmBinary(c.program).length;
    const t4 = performance.now(); engines.wasm(c.program, c.at.end); const t5 = performance.now();
    [t1 - t0, t3 - t2, t5 - t4].forEach((x, k) => times[k].push(x));
  }
  console.log(`| ${what} | ${functions} | ${plain.toLocaleString('en-US')} | ${small.toLocaleString('en-US')} | ${times.map(t => median(t).toFixed(0)).join(' | ')} |`);
}
