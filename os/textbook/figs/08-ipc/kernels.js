// Figure 8.1 — two ways to place the same services. Left: a monolithic kernel, where file systems and drivers are
// kernel code. Right: OS-4, read from a real boot of the cat system: each process with the imports its module
// declares, and the kernel with its endpoints. Red: the one path between OS-4's processes, a message through the kernel.
const S = require('../_svg.js');
const P = require('book:lib/programs-08');
module.exports = () => {
  const k = P.boot('cat');
  let b = '';
  // left: monolithic
  const L = 16, W = 300;
  b += S.text(L, 18, 'a monolithic kernel', 'lbl mut');
  b += S.line(L, 98, L + W, 98, 'mut dash', 1);
  b += S.text(L + W, 92, 'user mode', 'mut', 'end') + S.text(L + W, 112, 'kernel mode', 'mut', 'end');
  ['shell', 'cat', 'editor'].forEach((n, i) => { b += S.rect(L + 10 + i * 98, 34, 86, 40, 'f-paper') + S.text(L + 53 + i * 98, 58, n, 'b', 'middle'); });
  b += S.rect(L + 10, 122, W - 20, 150, 'f-fill2');
  const parts = ['system calls', 'scheduler', 'memory', 'file systems', 'device drivers', 'network stack'];
  parts.forEach((n, i) => { const x = L + 22 + (i % 2) * 136, y = 134 + Math.floor(i / 2) * 44; b += S.rect(x, y, 124, 34, i >= 3 ? 'f-paper' : 'f-fill') + S.text(x + 62, y + 21, n, '', 'middle'); });
  b += S.arrow(L + 151, 74, L + 151, 130, 'ink', 1.4) + S.text(L + 157, 90, 'a system call', 'mut');
  b += S.text(L + 10, 310, 'a driver bug runs with the whole kernel’s authority', 'mut');
  // right: OS-4
  const R = 356, RW = 308;
  b += S.text(R, 18, 'OS-4: a microkernel', 'lbl mut');
  b += S.line(R, 162, R + RW, 162, 'mut dash', 1);
  b += S.text(R + RW, 156, 'instances', 'mut', 'end') + S.text(R + RW, 176, 'host: the kernel', 'mut', 'end');
  const order = ['client', 'files', 'console'];
  const procs = order.map((n) => k.procs.find((p) => p.name === n));
  const bw = 96, gap = 10;
  procs.forEach((p, i) => {
    const x = R + i * (bw + gap), y = 30;
    b += S.rect(x, y, bw, 104, 'f-paper');
    b += S.text(x + bw / 2, y + 16, p.name === 'client' ? 'client: cat' : p.name + ' server', 'b', 'middle');
    p.mod.imports.forEach((im, j) => b += S.text(x + 6, y + 36 + j * 14, `${im.module}.${im.name}`, im.module === 'dev' ? 'b' : '', 'start', S.mono + ' font-size="10"'));
    b += S.text(x + 6, y + 96, `${p.mod.memory.min} page, own memory`, 'mut', 'start', 'font-size="9.5"');
  });
  b += S.rect(R, 180, RW, 112, 'f-fill2');
  b += S.text(R + 10, 226, 'processes, endpoints and a run queue', 'b');
  b += S.text(R + 10, 244, `endpoints ${[...k.eps.keys()].map((n) => `"${n}"`).join(' and ')}, each with a contract`, '');
  b += S.text(R + 10, 262, 'messages: lift (copy in), check, lower (copy out)', '');
  b += S.text(R + 10, 280, 'devices: putc to the console driver only', 'mut');
  // the message path: client -> kernel -> files
  const cx = R + bw / 2, fx = R + bw + gap + bw / 2;
  b += S.line(cx, 134, cx, 202, 'acc', 1.6) + S.line(cx, 202, fx, 202, 'acc', 1.6) + S.arrow(fx, 202, fx, 136, 'acc', 1.6);
  b += S.text((cx + fx) / 2, 197, 'get("motd")', 'acc', 'middle');
  b += S.text(R, 310, 'a driver bug can damage only the driver’s own instance', 'mut');
  return S.svg(680, 318, b);
};
if (require.main === module) process.stdout.write(module.exports());
