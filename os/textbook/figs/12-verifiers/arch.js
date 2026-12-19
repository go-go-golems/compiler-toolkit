// Figure 12.1 — the parts of eBPF in Linux, and their counterparts in OS-6 Sieve: the path from a loader to a hook,
// through the verifier and the JIT, with the helpers and maps an admitted program uses. The rows come from the table
// below; Sieve's helpers are read from lib/os6.js.
const S = require('../_svg.js');
const O = require('book:lib/os6');
const ROWS = [
  ['loader', ['a user program calls', 'bpf(BPF_PROG_LOAD)'], ['Sieve.load(src)']],
  ['verifier', ['CFG check, then every path; per', 'register: type, bounds, known bits'], ['verify(): an interval for every', 'local and operand-stack slot']],
  ['JIT compiler', ['eBPF to x86-64, ARM64,', 'RISC-V and others'], ['the browser’s engine', 'compiles the module']],
  ['hook', ['XDP in the driver, kprobes,', 'tracepoints, LSM, sched_ext'], ['the tap on OS-4’s message path', '(Chapter 11)']],
];
module.exports = () => {
  const helpers = Object.keys(O.HELPERS).join(', ');
  const lx = 150, rx = 430, bw = 236, bh = 40, top = 44, gap = 22;
  let b = S.text(lx, 18, 'Linux', 'lbl mut') + S.text(rx, 18, 'OS-6 Sieve', 'lbl mut');
  ROWS.forEach(([name, linux, sieve], i) => {
    const y = top + i * (bh + gap), hot = name === 'verifier';
    b += S.text(16, y + 24, name, hot ? 'b acc' : 'b');
    const lines = (x, ls) => ls.map((t, k) => S.text(x + 8, y + (ls.length === 1 ? 24 : 17 + k * 14), t, hot ? 'acc' : '')).join('');
    b += S.rect(lx, y, bw, bh, hot ? 'f-sel acc' : 'f-paper', hot ? 'stroke-width="1"' : '') + lines(lx, linux);
    b += S.rect(rx, y, bw, bh, hot ? 'f-sel acc' : 'f-fill', hot ? 'stroke-width="1"' : '') + lines(rx, sieve);
    if (i < ROWS.length - 1) { b += S.arrow(lx + bw / 2, y + bh, lx + bw / 2, y + bh + gap, 'ink', 1.2) + S.arrow(rx + bw / 2, y + bh, rx + bw / 2, y + bh + gap, 'ink', 1.2); }
    if (hot) { b += S.text(lx + bw / 2 - 8, y + bh + 15, 'rejected: a log; nothing runs', 'mut', 'end'); }
  });
  const y = top + ROWS.length * (bh + gap) + 4;
  b += S.text(16, y + 20, 'state and services', 'b');
  b += S.rect(lx, y, bw / 2 - 4, 46, 'f-fill2') + S.text(lx + 8, y + 18, 'helpers, kfuncs', 'b') + S.text(lx + 8, y + 34, 'by number or BTF id', 'mut');
  b += S.rect(lx + bw / 2 + 4, y, bw / 2 - 4, 46, 'f-fill2') + S.text(lx + bw / 2 + 12, y + 18, 'maps', 'b') + S.text(lx + bw / 2 + 12, y + 34, 'arrays, hash tables', 'mut');
  b += S.rect(rx, y, bw / 2 - 4, 46, 'f-fill2') + S.text(rx + 8, y + 18, 'helpers', 'b') + S.text(rx + 8, y + 34, helpers, 'mut', 'start', 'font-size="9.5"');
  b += S.rect(rx + bw / 2 + 4, y, bw / 2 - 4, 46, 'f-fill2') + S.text(rx + bw / 2 + 12, y + 18, 'map', 'b') + S.text(rx + bw / 2 + 12, y + 34, '16 counters', 'mut');
  b += S.line(lx + bw / 2, y - 18, lx + bw / 2, y, 'mut dash', 1) + S.line(rx + bw / 2, y - 18, rx + bw / 2, y, 'mut dash', 1);
  b += S.text(16, y + 70, 'A program reaches the kernel only through helpers and maps; user space reads the maps.', 'mut');
  return S.svg(680, y + 82, b);
};
if (require.main === module) process.stdout.write(module.exports());
