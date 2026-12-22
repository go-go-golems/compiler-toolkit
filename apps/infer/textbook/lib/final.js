// lib/final.js: the engine that Chapter 11 ended with, without tuning again: the kernels that won on the book's machine, by name.
const C = require('book:lib/choose'), F = require('book:lib/fuse'), T = require('book:lib/tuner'), { network } = require('book:lib/network'), { programOf } = require('book:lib/program');
const NAMES = ['preparation', 'convolution 1', 'convolution 2', 'convolution 3', 'convolution 4', 'convolution 5', 'convolution 6', 'matrix product 1', 'matrix product 2', 'average', 'matrix product 3'];
// for every kernel: the winner for channels first, and for channels last
const WON = [['walk W=8'], ['channels last Q=4 D=8', 'direct, last Q=6 D=8'], ['winograd m=4', 'winograd, last m=4'], ['winograd m=4', 'winograd, last m=4'], ['channels last Q=2 D=16', 'direct, last Q=2 D=16'], ['winograd m=4', 'winograd, last m=4'], ['winograd m=4', 'winograd, last m=4'], ['matmul R=2 C=16 packed=true', 'matmul R=2 C=16 packed=true'], ['matmul R=2 C=16 packed=false'], ['reduce W=16'], ['matmul R=3 C=16 packed=true']], LAST = [0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0], FIRST = LAST.map(() => 0);
// one plain kernel for everything, without workspace
const PLAIN = [['walk W=8'], ...Array(6).fill(['direct D=1 Q=16', 'direct, last Q=2 D=16']), ['matmul R=2 C=16 packed=false', 'matmul R=2 C=16 packed=false'], ['matmul R=2 C=16 packed=false'], ['reduce W=16'], ['matmul R=2 C=16 packed=false']];
// a tuner that already knows the answers
const known = (won) => { const list = won.flat(); return (k, { tactics } = {}) => { const name = list.shift(), c = T.candidates(k, tactics).find((q) => q.name === name); if (!c) throw new Error(`no candidate ${name}`); return { winner: { ...c, us: 1 } }; }; };
function problem(fn = network(), won = WON) { const base = F.fuse(F.kernelsOf(fn)); return { fn, base, problem: C.problemOf(base, { tune: known(won), convertUs: () => 1 }) }; }
const program = ({ layouts = LAST, fn = network(), won = WON } = {}) => { const p = problem(fn, won); return programOf(p.problem, layouts, { param: p.fn.params[0], result: p.base.result, types: p.base.types, names: NAMES }); };
module.exports = { program, problem, known, NAMES, WON, PLAIN, LAST, FIRST };
