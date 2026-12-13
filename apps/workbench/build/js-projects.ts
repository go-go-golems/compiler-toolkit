import { readdirSync, readFileSync } from 'node:fs';
import { blankJSProject } from '../src/js/projects.ts';

export const catalog = [
  { id: 'twice', title: 'Twice', group: '1 · Expressions', fn: 'twice', about: 'Follow a single addition into floating-point code.', mode: 'body', expected: 42 },
  { id: 'clamp', title: 'Clamp a value', group: '1 · Expressions', fn: 'clamp', about: 'Compare early returns with a nested expression.', mode: 'body', expected: [0,7,10] },
  { id: 'plus', title: 'One operator, two results', group: '1 · Expressions', fn: 'combine', about: 'Call the same addition with numbers and strings.', mode: 'body', expected: [42,"402"] },
  { id: 'fallback', title: 'Zero is a reading', group: '1 · Expressions', fn: 'read', about: 'Distinguish a missing value from a false one.', mode: 'body', expected: [0,12,9] },
  { id: 'rgb', title: 'Unpack a pixel', group: '1 · Expressions', fn: 'unpack', about: 'Shift and mask a packed RGB value.', mode: 'body', expected: [51,102,204] },
  { id: 'gcd', title: 'Euclid’s loop', group: '2 · Loops and calls', fn: 'gcd', about: 'Follow values around a loop back edge.', mode: 'body', expected: 21 },
  { id: 'dot', title: 'Dot product', group: '2 · Loops and calls', fn: 'dot', about: 'Inspect indexed reads and a loop-carried sum.', mode: 'body', expected: 32 },
  { id: 'fib', title: 'Recursive Fibonacci', group: '2 · Loops and calls', fn: 'fib', about: 'Find two recursive calls that return to the same frame.', mode: 'body', expected: 55 },
  { id: 'hot-call', title: 'Inline a hot call', group: '2 · Loops and calls', fn: 'sum', about: 'Compare inlining budgets using the same recorded calls.', mode: 'body', expected: 90 },
  { id: 'dispatch', title: 'A changing callee', group: '2 · Loops and calls', fn: 'applyTwice', about: 'Send two functions through one call site.', mode: 'body', expected: [5,12] },
  { id: 'counter', title: 'Two independent counters', group: '3 · State and effects', fn: 'counter', about: 'Capture state across calls without sharing it between instances.', mode: 'body', expected: [11,12,101,13] },
  { id: 'shapes', title: 'Two shapes, one property', group: '3 · State and effects', fn: 'area', about: 'Read the same named fields in different layouts.', mode: 'body', expected: [12,30] },
  { id: 'exceptions', title: 'Recover a failed lookup', group: '3 · State and effects', fn: 'lookup', about: 'Follow a thrown value through catch and finally.', mode: 'body', expected: [7,42] },
  { id: 'histogram', title: 'Count a word', group: '3 · State and effects', fn: 'counts', about: 'Build a histogram with dynamic keys.', mode: 'body', expected: [3,2,1] },
  { id: 'sort', title: 'Insertion sort', group: '4 · Algorithms', fn: 'sort', about: 'Watch one loop move values inside another.', mode: 'body', expected: [1,2,2,5,8] },
  { id: 'binary-search', title: 'Lower bound', group: '4 · Algorithms', fn: 'lowerBound', about: 'Shrink a half-open range without losing a duplicate.', mode: 'body', expected: [1,3,5] },
  { id: 'scanner', title: 'Scan decimal tokens', group: '4 · Algorithms', fn: 'sumTokens', about: 'Turn characters into numbers with a tiny state machine.', mode: 'body', expected: 102 },
  { id: 'stack', title: 'A postfix calculator', group: '4 · Algorithms', fn: 'evaluate', about: 'Interpret a short stack program inside the JS interpreter.', mode: 'body', expected: 35 },
  { id: 'mandelbrot', title: 'Mandelbrot escape times', group: '4 · Algorithms', fn: 'escape', about: 'Trace a floating-point recurrence with an early exit.', mode: 'body', expected: [12,12,3,2] },
  { id: 'modules', title: 'Linked modules', group: '5 · Modules', fn: 'main.js:main', about: 'Follow an imported call across two source files.', mode: 'modules', expected: {"total":42} },
  { id: 'ledger', title: 'A modular ledger', group: '5 · Modules', fn: 'account.js:account', about: 'Combine imports, captured state, guards and repeated calls.', mode: 'modules', expected: {"accepted":3} },
];

export function gatherJS() {
  return catalog.map(({ id, title, group, fn, about, mode }) => {
    const dir = new URL('../projects/js/' + id + '/', import.meta.url);
    const files = Object.fromEntries(readdirSync(dir).map(name => [name, readFileSync(new URL(name, dir), 'utf8')]));
    const spec = blankJSProject(id);
    Object.assign(spec, { title, about, group, licence: 'MIT', focus: { file: 'main.js', fn, view: 'about' } });
    spec.compile.options.mode = mode;
    const size = { files: Object.keys(files).length, bytes: Object.values(files).reduce((n, t) => n + Buffer.byteLength(t), 0) };
    return { spec, size, files };
  });
}
