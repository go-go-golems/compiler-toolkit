// lib/quanttest.js: the second network with fewer bits, and how well it still reads digits. For Chapter 12, its sketch and its playground.
const { network } = require('book:lib/network'), Q = require('book:lib/quant'), E7 = require('book:lib/engine7'), { KernelCache } = require('book:lib/engine6'), P = require('book:lib/pictures'), C = require('book:lib/calibration');
let CAL = null, LIST = null, EXACT = [], PLAIN = null; const cache = new KernelCache(), MOVES = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
const calibration = () => (CAL ||= [...Q.observe(network(), Array.from({ length: C.count }, (_, i) => C.picture(i))).values()]);
// the 360 test pictures, and the same moved by one pixel in four directions
const pictures = () => (LIST ||= MOVES.flatMap(([dy, dx]) => Array.from({ length: P.count }, (_, i) => ({ x: P.picture(i, dy, dx).data, label: P.labels[i] }))));
// the scores with 32 bits, computed when they are asked for the first time
const exactOf = (i) => { PLAIN ||= E7.build(network(), { cache }); return (EXACT[i] ||= Array.from(PLAIN(pictures()[i].x))); };
const exact = () => pictures().map((_, i) => exactOf(i));
const seenFor = (fn) => new Map(Q.inputsOf(fn).map((v, i) => [v, calibration()[i]]));
function engine(options) { const fn = network(); return E7.build(Q.quantized(fn, { ...options, seen: seenFor(fn) }), { cache }); }
// right answers among the first n pictures, and the error of the scores, relative to the spread of the exact ones
function judge(run, n = 1800) { const got = [], list = pictures().slice(0, n), right = Q.accuracy(run, list, got), e = exact(); let d = 0, m = 0, k = 0; for (let i = 0; i < n; i++) { const mean = e[i].reduce((a, b) => a + b, 0) / 10; for (let j = 0; j < 10; j++) { d += (got[i][j] - e[i][j]) ** 2; m += (e[i][j] - mean) ** 2; k++; } } return { right, of: n, error: Math.sqrt(d / m) }; }
const NAMES = ['convolution 1', 'convolution 2', 'convolution 3', 'convolution 4', 'convolution 5', 'convolution 6', 'matrix product 1', 'matrix product 2', 'matrix product 3'];
module.exports = { calibration, pictures, exact, exactOf, engine, judge, seenFor, cache, NAMES };
