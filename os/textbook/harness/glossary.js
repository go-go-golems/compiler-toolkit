// harness/glossary.js — each term the book defines in bold, the spellings that count as a use, and options:
// cs: case-sensitive; preface: uses in the preface are allowed before the definition (words of the book's subject).
// It grows with every newcomer read; check.js applies the term-order rule over the book in reading order.
const BASE = [
  // Preface
  ['bench', 'bench(?:es)?'],
  ['sketch', 'sketch(?:es)?'],
  ['example operating system', 'example operating systems?'],
  // Chapter 1
  ['operating system', 'operating systems?', { preface: true }],
  ['kernel', 'kernels?', { preface: true }],
  ['process', 'process(?:es)?', { preface: true }],
  ['register', 'registers?'],
  ['instruction', 'instructions?'],
  ['privilege mode', 'privilege modes?|user mode|kernel mode'],
  ['trap', 'traps?|trapped|trapping'],
  ['system call', 'system calls?|syscalls?', { preface: true }],
  ['interrupt', 'interrupts?'],
  ['address space', 'address spaces?'],
  ['virtual machine', 'virtual machines?'],
  ['WebAssembly', 'WebAssembly|Wasm', { cs: true, preface: true }],
  ['module', 'modules?'],
  ['instance', 'instances?'],
  ['engine', 'engines?'],
  ['host', 'hosts?'],
  ['guest', 'guests?'],
  ['linear memory', 'linear memor(?:y|ies)'],
  ['import', 'imports?|imported'],
  ['export', 'exports?|exported'],
  ['stack machine', 'stack machines?|operand stack'],
  ['call stack', 'call stacks?'],
  ['program counter', 'program counters?'],
  ['validation', 'validation|validator|validates?|validated'],
  ['crossing', 'crossings?'],
  ['fuel', '[Ff]uel', { preface: true, cs: true }],
  ['monitor', 'monitors?'],
];
// each chapter writer adds its terms in glossary/NN-slug.js (module.exports = [[term, spellings, opts], …]), in book order
const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '..', 'glossary');
if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).sort()) if (f.endsWith('.js')) BASE.push(...require(path.join(dir, f)));
module.exports = BASE;
