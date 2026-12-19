// Figure 1.1 — the conventional picture: programs in user mode, the kernel in kernel mode, the hardware; and the
// three ways control enters the kernel. Box positions are laid out from one grid; nothing is placed by eye.
const S = require('../_svg.js');
module.exports = () => {
  const W = 680, x0 = 120, x1 = 660, rowY = { user: 30, kernel: 138, hw: 222 }, rowH = { user: 44, kernel: 40, hw: 40 };
  let b = '';
  b += S.text(16, rowY.user + 26, 'user mode', 'lbl mut');
  b += S.text(16, rowY.kernel + 24, 'kernel mode', 'lbl mut');
  b += S.text(16, rowY.hw + 24, 'hardware', 'lbl mut');
  b += S.line(16, rowY.kernel - 24, W - 16, rowY.kernel - 24, 'mut dash', 1);
  b += S.text(16, rowY.kernel - 30, 'privilege boundary', 'mut');
  // three programs
  const progs = ['program A', 'program B', 'shell'], pw = 140, gap = (x1 - x0 - 3 * pw) / 2;
  const px = progs.map((_, i) => x0 + i * (pw + gap));
  progs.forEach((p, i) => { b += S.rect(px[i], rowY.user, pw, rowH.user, 'f-paper'); b += S.text(px[i] + pw / 2, rowY.user + 18, p, 'b', 'middle'); b += S.text(px[i] + pw / 2, rowY.user + 34, 'its own address space', 'mut', 'middle'); });
  // kernel
  b += S.rect(x0, rowY.kernel, x1 - x0, rowH.kernel, 'f-fill2');
  b += S.text((x0 + x1) / 2, rowY.kernel + 25, 'kernel: page tables, scheduler, drivers, files', 'b', 'middle');
  // hardware
  const hw = ['CPU', 'memory + MMU', 'timer', 'disk', 'console'], hwW = (x1 - x0 - 4 * 10) / 5;
  hw.forEach((h, i) => { const x = x0 + i * (hwW + 10); b += S.rect(x, rowY.hw, hwW, rowH.hw, 'f-fill'); b += S.text(x + hwW / 2, rowY.hw + 24, h, '', 'middle'); });
  // arrows: system call from A, fault from B, interrupt from the timer, return to the shell
  const ax = px[0] + pw / 2, bx = px[1] + pw / 2, sx = px[2] + pw / 2, timerX = x0 + 2 * (hwW + 10) + hwW / 2;
  b += S.arrow(ax, rowY.user + rowH.user, ax, rowY.kernel, 'ink', 1.6);
  b += S.text(ax + 6, rowY.user + rowH.user + 22, 'system call (trap)', '', 'start');
  b += S.arrow(bx, rowY.user + rowH.user, bx, rowY.kernel, 'acc', 1.6);
  b += S.text(bx + 6, rowY.user + rowH.user + 22, 'fault (trap)', 'acc', 'start');
  b += S.arrow(sx + 30, rowY.kernel, sx + 30, rowY.user + rowH.user, 'ink', 1);
  b += S.text(sx + 24, rowY.user + rowH.user + 22, 'return', 'mut', 'end');
  b += S.arrow(timerX, rowY.hw, timerX, rowY.kernel + rowH.kernel, 'ink', 1.6);
  b += S.text(timerX + 6, rowY.hw - 6, 'interrupt', '', 'start');
  return S.svg(W, rowY.hw + rowH.hw + 10, b);
};
if (require.main === module) process.stdout.write(module.exports());
