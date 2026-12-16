// lib/meter-06.js — the fuel pass of Chapter 6 (§6.2): a compiler pass over the book's flat WAT that makes a program
// count its own progress. It adds a mutable global $fuel and an import os.preempt, and inserts a check at the entry of
// every function and at the head of every loop:
//
//     global.get $fuel  i32.const 1  i32.sub  global.set $fuel      ;; charge one unit
//     global.get $fuel  i32.eqz  if  call $preempt  global.set $fuel  end   ;; at zero, ask the kernel for more
//
// os.preempt () → i32 is where the kernel gets control: it may switch to another process, and it returns the fuel of
// the program's next slice. Every infinite run passes a check infinitely often, because in WebAssembly the only ways
// to execute an instruction again are a branch back to a loop and a call.
//
//   const { meter } = require('book:lib/meter-06');
//   meter(src, { fuel: 100 }) → { text, inserted: [line numbers of the output that the pass added], checks }

const CHECK = [
  'global.get $fuel',
  'i32.const 1',
  'i32.sub',
  'global.set $fuel',
  'global.get $fuel',
  'i32.eqz',
  'if',
  '  call $preempt',
  '  global.set $fuel',
  'end',
];
const FAST = 7;   // steps of a check that does not call the kernel: the first seven lines, `if` jumping past its end

function meter(src, { fuel = 100 } = {}) {
  const lines = src.split('\n'), out = [], inserted = [];
  let checks = 0;
  const add = (s, mark) => { out.push(s); if (mark) inserted.push(out.length - 1); };
  const indentOf = (s) => s.match(/^\s*/)[0];
  const lastImport = lines.reduce((k, L, i) => (/^\s*\(import\b/.test(L) ? i : k), 0);   // imports come before all else
  lines.forEach((L, i) => {
    const t = L.trim();
    add(L);
    if (/^\(module\b/.test(t)) add('  (import "os" "preempt" (func $preempt (result i32)))', true);   // the pass's two
    if (i === lastImport) add(`  (global $fuel (mut i32) (i32.const ${fuel}))`, true);               // additions
    if (i === lastImport || /^\(module\b/.test(t)) return;
    let ind = null;
    if (/^\(func\b/.test(t)) ind = indentOf(lines[i + 1] || '    ');          // function entry: before its first instruction
    else if (/^loop\b/.test(t)) ind = indentOf(L) + '  ';                      // loop header: the first thing inside the loop
    if (ind === null) return;
    checks++;
    for (const c of CHECK) add(ind + c, true);
  });
  // a function whose body is on its header line ends with `))`; the check is inserted after the header, which is fine
  // because the book writes one instruction per line and never puts instructions on a header
  return { text: out.join('\n'), inserted, checks };
}

module.exports = { meter, CHECK, FAST };
