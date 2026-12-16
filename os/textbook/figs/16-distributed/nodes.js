// Figure 16.1 — the two-node system of lib/net16.js: what each node holds, the shared prefix table and the link.
// Node contents (files, console, prefix table, link parameters) are read from world(); the process is cat of
// /home/ada/notes.txt spawned on alpha, and its handle table is the one the kernel built when it opened the file.
const S = require('../_svg.js');
const F = require('./_lib.js');
const N = require('book:lib/net16'), P = require('book:lib/programs-16');
module.exports = () => {
  const w = N.world(), net = w.net;
  const p = w.alpha.spawn(P.cat('/home/ada/notes.txt', 64));
  while (p.machine.running && !p.rec.handles[3]) p.machine.step();     // run until the file is open
  const H = p.rec.handles;
  let b = '';
  const top = 56, boxH = 214, A = { x: 16, w: 250 }, B = { x: 414, w: 250 }, L = { x: 286, w: 108 };
  // the shared prefix table
  b += S.text(340, 16, 'one name space: the prefix table both kernels use', 'lbl mut', 'middle');
  net.prefixes.forEach(([pre, node], i) => { b += S.text(250 + i * 120, 34, `${pre}  →  ${node}`, '', 'start', S.mono); });
  b += S.line(16, 44, 664, 44, 'hair', 1);
  // node boxes
  for (const [X, k] of [[A, w.alpha], [B, w.beta]]) {
    b += S.rect(X.x, top, X.w, boxH, 'f-fill');
    b += S.text(X.x + 10, top + 18, `node ${k.name}`, 'b');
    b += S.rect(X.x + 10, top + boxH - 40, X.w - 20, 30, 'f-fill2');
    b += S.text(X.x + X.w / 2, top + boxH - 21, `kernel ${k.name}`, '', 'middle');
    const files = [...k.files.keys()];
    b += S.text(X.x + 10, top + 38, 'files it stores', 'lbl mut');
    files.forEach((f, i) => b += S.text(X.x + 10, top + 54 + i * 14, f, f === '/home/ada/notes.txt' ? 'acc' : '', 'start', S.mono + ' font-size="10"'));
  }
  // alpha: console and the process
  b += S.rect(A.x + 150, top + 26, 90, 30, 'f-paper') + S.text(A.x + 195, top + 45, 'console', '', 'middle');
  const px = A.x + 10, py = top + 70;
  b += S.rect(px, py, A.w - 20, 80, 'f-paper');
  b += S.text(px + 8, py + 16, `process ${p.pid}: cat, home node alpha`, 'b');
  b += S.text(px + 8, py + 31, 'handle table', 'lbl mut');
  H.forEach((h, i) => {
    const y = py + 44 + i * 10;
    const s = h.kind === 'console' ? `${i}  console on ${h.node}` : `${i}  file on ${h.node}, ref ${h.ref}, epoch ${h.epoch}`;
    b += S.text(px + 8, y, s, h.kind === 'file' ? 'acc' : 'mut', 'start', S.mono + ' font-size="9"');
  });
  // the link
  const ly = top + boxH - 25;
  b += S.rect(L.x, ly - 50, L.w, 40, 'f-paper');
  b += S.text(L.x + L.w / 2, ly - 35, 'link', 'b', 'middle');
  b += S.text(L.x + L.w / 2, ly - 21, `L = ${net.latency} µs, b = ${net.perByte} µs/B`, 'mut', 'middle', 'font-size="9"');
  b += S.line(A.x + A.w - 10, ly, B.x + 10, ly, 'ink', 1);
  b += S.line(L.x + L.w / 2, ly - 10, L.x + L.w / 2, ly, 'ink', 1);
  // the red path: a read on handle 3 goes down into alpha's kernel, over the link, up to the file on beta
  const hx = px + 205, fy = top + 54;
  b += F.arrow(hx, py + 71, hx, top + boxH - 41, 'acc', 1.4);
  b += S.line(A.x + A.w - 10, ly, B.x + 10, ly, 'acc', 1.6);
  b += F.arrow(B.x + 175, top + boxH - 40, B.x + 175, fy + 4, 'acc', 1.4);
  b += S.text(L.x + L.w / 2, top + boxH + 18, 'a read on handle 3 is a message to beta and back', 'acc', 'middle');
  return S.svg(680, top + boxH + 24, b);
};
if (require.main === module) process.stdout.write(module.exports());
