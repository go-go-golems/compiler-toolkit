// Figure 4.1 — one linear memory under compiler-toolkit's x86-64 runtime: an 8 GiB reservation with no access, the
// current size read-write, and the largest effective address an access can compute. The constants are the runtime's
// (packages/run/src/native/runtime.c: #define RESERVE (8ull << 30)) and WebAssembly's (an i32 address plus a u32 offset).
const S = require('../_svg.js');
const { PAGE } = require('book:lib/machine');
const RESERVE = 2 ** 33, MAXEA = (2 ** 32 - 1) + (2 ** 32 - 1);
module.exports = () => {
  let b = '';
  const x0 = 40, x1 = 640, y = 56, h = 34;
  // not to scale: the first page gets 60 px, the rest of the first 4 GiB and the second 4 GiB 270 px each
  const X = (a) => (a <= PAGE ? x0 + (a / PAGE) * 60 : a <= 2 ** 32 ? x0 + 60 + ((a - PAGE) / (2 ** 32 - PAGE)) * 270 : x0 + 330 + ((a - 2 ** 32) / (RESERVE - 2 ** 32)) * 270);
  b += S.text(x0, 20, 'one linear memory: 8 GiB of address space reserved (PROT_NONE)', 'lbl mut');
  b += S.rect(X(0), y, X(PAGE) - X(0), h, 'f-fill2');
  b += S.rect(X(PAGE), y, X(RESERVE) - X(PAGE), h, 'f-paper', 'stroke="currentColor" stroke-width="0.8" stroke-dasharray="4 3"');
  b += S.text((X(0) + X(PAGE)) / 2, y + 15, '1 page', 'b', 'middle') + S.text((X(0) + X(PAGE)) / 2, y + 28, 'read-write', 'mut', 'middle');
  b += S.text((X(PAGE) + X(2 ** 32)) / 2, y + 21, 'no access: a load or store here faults', 'mut', 'middle');
  b += S.text((X(2 ** 32) + X(RESERVE)) / 2, y + 21, 'and the signal handler makes it a trap', 'mut', 'middle');
  // address ticks
  for (const [a, t] of [[0, '0'], [PAGE, '64 KiB'], [2 ** 32, '4 GiB'], [RESERVE, '8 GiB']]) {
    b += S.line(X(a), y - 6, X(a), y + h + 6, 'ink', 1);
    b += S.text(X(a), y - 10, t, 'mut', a === 0 ? 'start' : a === RESERVE ? 'end' : 'middle');
  }
  // what an access can compute
  const yb = y + h + 26;
  b += S.line(X(0), yb, X(2 ** 32) - 2, yb, 'ink', 1) + S.line(X(0), yb - 4, X(0), yb + 4, 'ink', 1) + S.line(X(2 ** 32) - 2, yb - 4, X(2 ** 32) - 2, yb + 4, 'ink', 1);
  b += S.text((X(0) + X(2 ** 32)) / 2, yb + 16, 'the address on the stack: an i32, read unsigned, below 2³²', '', 'middle');
  b += S.line(X(2 ** 32) + 2, yb, X(RESERVE) - 2, yb, 'ink', 1) + S.line(X(2 ** 32) + 2, yb - 4, X(2 ** 32) + 2, yb + 4, 'ink', 1) + S.line(X(RESERVE) - 2, yb - 4, X(RESERVE) - 2, yb + 4, 'ink', 1);
  b += S.text((X(2 ** 32) + X(RESERVE)) / 2, yb + 16, 'plus the offset in the instruction: below 2³²', '', 'middle');
  const ya = yb + 44;
  b += S.path(`M${S.r(X(0))},${ya} L${S.r(X(MAXEA) - 3)},${ya} L${S.r(X(MAXEA) - 3)},${y + h + 4}`, 'acc', 1.6, 'fill="none" marker-end="url(#ara)"');
  b += S.text(X(0), ya + 16, `the largest effective address: (2³² − 1) + (2³² − 1) = ${MAXEA.toLocaleString('en-US')}, below 8 GiB = ${RESERVE.toLocaleString('en-US')}`, 'acc');
  // the two builds
  const yt = ya + 48;
  b += S.text(x0, yt, 'default build', 'b') + S.text(x0 + 104, yt, 'loads and stores compiled with no check; an access past the current size faults in the reservation', '');
  b += S.text(x0, yt + 18, '--checked build', 'b') + S.text(x0 + 104, yt + 18, 'mem.check before every access: a compare and a branch to a trap; what a 32-bit target must do', '');
  b += S.text(x0, yt + 36, 'memory.grow', 'b') + S.text(x0 + 104, yt + 36, 'mprotect: more of the reservation becomes read-write; nothing moves', '');
  return S.svg(680, yt + 50, b);
};
module.exports.constants = { RESERVE, MAXEA };
if (require.main === module) process.stdout.write(module.exports());
