// Figure 1.3 — the same picture on a WebAssembly host. The engine runs the instances; the host embeds the engine; the
// kernel is host code. Arrows: the host calls an export, a guest calls an import and the call returns to it, a trap fails
// the host's call. The missing arrow is the point: no interrupt reaches the guest.
const S = require('../_svg.js');
module.exports = () => {
  const host = { x: 100, y: 12, w: 564, h: 300 }, eng = { x: 116, y: 38, w: 532, h: 108 }, ker = { x: 116, y: 250, w: 532, h: 46 };
  let b = '';
  b += S.rect(host.x, host.y, host.w, host.h, 'f-paper', 'stroke="currentColor" stroke-width="0.8" stroke-dasharray="4 3"');
  b += S.text(host.x + 10, host.y + 17, 'host: the JavaScript in this page, which embeds the engine', 'mut');
  b += S.rect(eng.x, eng.y, eng.w, eng.h, 'f-fill');
  b += S.text(eng.x + 10, eng.y + 16, 'engine: validates and runs the instances (V8, Wasmtime, the teaching machine)', '');
  const pw = 160, gap = (eng.w - 20 - 3 * pw) / 2, iy = eng.y + 26, ih = 70;
  const ix = [0, 1, 2].map((i) => eng.x + 10 + i * (pw + gap));
  ['instance A', 'instance B', 'instance C'].forEach((n, i) => {
    b += S.rect(ix[i], iy, pw, ih, 'f-paper') + S.text(ix[i] + pw / 2, iy + 17, n, 'b', 'middle');
    b += S.rect(ix[i] + 12, iy + 28, pw - 24, 30, 'f-fill2') + S.text(ix[i] + pw / 2, iy + 47, 'its own linear memory', 'mut', 'middle');
  });
  b += S.rect(ker.x, ker.y, ker.w, ker.h, 'f-fill2');
  b += S.text(ker.x + ker.w / 2, ker.y + 19, 'kernel: the host functions bound to the imports,', 'b', 'middle');
  b += S.text(ker.x + ker.w / 2, ker.y + 35, 'and the code that calls the exports', 'b', 'middle');
  const top = iy + ih, bot = ker.y, cx = ix.map((x) => x + pw / 2);
  // A: calls an import, and the call returns to A
  b += S.arrow(cx[0] - 22, top, cx[0] - 22, bot, 'ink', 1.6) + S.text(cx[0] - 28, top + 40, 'call an import', '', 'end');
  b += S.arrow(cx[0] + 22, bot, cx[0] + 22, top, 'ink', 1) + S.text(cx[0] + 28, top + 64, 'return to A', 'mut');
  // B: the host calls an export; a trap fails that call
  b += S.arrow(cx[1] - 22, bot, cx[1] - 22, top, 'ink', 1.6) + S.text(cx[1] - 28, top + 40, 'call an export', '', 'end') + S.text(cx[1] - 28, top + 54, '(_start)', 'mut', 'end');
  b += S.arrow(cx[1] + 22, top, cx[1] + 22, bot, 'acc', 1.6) + S.text(cx[1] + 28, top + 64, 'trap: the call fails', 'acc');
  // C: no interrupt
  b += S.line(cx[2], bot, cx[2], top + 8, 'mut dot', 1);
  b += S.line(cx[2] - 5, top + 2, cx[2] + 5, top + 12, 'mut', 1) + S.line(cx[2] + 5, top + 2, cx[2] - 5, top + 12, 'mut', 1);
  b += S.text(cx[2] + 8, top + 40, 'no interrupt', 'mut');
  b += S.text(16, top + 40, 'boundary', 'lbl mut');
  b += S.line(16, top + 48, ker.x - 6, top + 48, 'mut dash', 1);
  const below = host.y + host.h + 10;
  b += S.rect(host.x, below, host.w, 30, 'f-paper', 'stroke="currentColor" stroke-width="0.8" stroke-dasharray="4 3"');
  b += S.text(host.x + host.w / 2, below + 19, 'a browser or a process, on a conventional OS and hardware (Figure 1.1)', 'mut', 'middle');
  return S.svg(680, below + 38, b);
};
if (require.main === module) process.stdout.write(module.exports());
