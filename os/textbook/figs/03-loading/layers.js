// Figure 3.6 — two places to put a capability interface such as WASI: implemented by the trusted host (left), or as
// an ordinary sandboxed module above a thin Linux interface, WALI's layering (right).
const S = require('../_svg.js');

module.exports = () => {
  let b = '';
  const box = (x, y, w, h, title, sub, cls = 'f-paper', tcls = 'b', extra = '') => S.rect(x, y, w, h, cls, extra) + S.text(x + w / 2, y + (sub ? h / 2 - 2 : h / 2 + 4), title, tcls, 'middle') + (sub ? S.text(x + w / 2, y + h / 2 + 12, sub, tcls === 'b' ? 'mut' : tcls, 'middle', 'font-size="10"') : '');
  const sandbox = (x, y, w, h) => S.rect(x, y, w, h, 'f-paper', 'stroke="currentColor" stroke-width="0.8" stroke-dasharray="4 3"');
  // left: WASI in the host
  const L = 20, W = 300;
  b += S.text(L, 18, 'WASI implemented by the host', 'b');
  b += sandbox(L, 30, W, 60) + S.text(L + 6, 44, 'inside WebAssembly instances', 'lbl mut');
  b += box(L + 70, 50, 160, 32, 'program (cat)', 'imports wasi:filesystem');
  b += box(L, 104, W, 44, 'host: engine + WASI', 'preopens, rights, path checks: trusted code', 'f-fill2');
  b += box(L, 160, W, 32, 'Linux', 'ordinary system calls', 'f-fill');
  b += S.arrow(L + 150, 82, L + 150, 104, 'ink', 1.2);
  // right: WALI's layering
  const R = 360;
  b += S.text(R, 18, 'WALI’s layering', 'b');
  b += sandbox(R, 30, W, 100) + S.text(R + 6, 44, 'inside WebAssembly instances', 'lbl mut');
  b += box(R + 14, 50, 130, 32, 'program (cat)', 'imports WASI');
  b += box(R + 166, 50, 120, 32, 'bash, sqlite', 'import WALI directly');
  b += box(R + 14, 92, 130, 32, 'WASI as a module', 'libuvwasi over WALI', 'f-sel acc', 'acc', 'stroke-width="1"');
  b += box(R, 142, W, 32, 'host: engine + WALI', '≈150 thin calls, nearly 1 to 1 with Linux', 'f-fill2');
  b += box(R, 186, W, 32, 'Linux', 'ordinary system calls', 'f-fill');
  b += S.arrow(R + 79, 82, R + 79, 92, 'ink', 1.2);
  b += S.arrow(R + 79, 124, R + 79, 142, 'acc', 1.2);
  b += S.arrow(R + 226, 82, R + 226, 142, 'ink', 1.2);
  b += S.text(L, 214, 'the policy is part of the trusted host', 'mut');
  b += S.text(R, 236, 'the policy is a module, isolated like the program it serves', 'acc');
  return S.svg(680, 246, b);
};
if (require.main === module) process.stdout.write(module.exports());
