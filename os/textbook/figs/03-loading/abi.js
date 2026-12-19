// Figure 3.2 — the first read of cat, from a real run of OS-1 (POSIX personality): the call's four numbers, the
// guest's linear memory (path, message, buffer) and the kernel's side (descriptor table, the file). The copy-out of
// 64 bytes from the file into the buffer is drawn in the accent.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat');
const { OS1, TREE } = require('book:lib/os1');
const P3 = require('book:lib/programs-03');
const show = (c) => (c === 10 ? '\\n' : c === 32 ? '·' : String.fromCharCode(c));

module.exports = () => {
  const r = new OS1().spawn(wat(P3.cat()), { personality: 'posix' });
  const open = r.calls[0], read = r.calls[1];
  const [fd, ptr, len] = read.args, path = open.in.bytes, out = read.out.bytes;
  let b = '';
  // the call: four numbers cross
  b += S.text(16, 18, 'the call', 'lbl mut');
  b += S.text(16, 38, `read(${fd}, ${ptr}, ${len})  →  ${read.result}`, 'b', 'start', S.mono + ' font-size="13"');
  b += S.text(220, 38, `three i32 arguments and one i32 result cross; the bytes stay in memory`, 'mut');
  // guest memory
  const gy = 60;
  b += S.rect(12, gy, 656, 150, 'f-paper', 'stroke="currentColor" stroke-width="0.8" stroke-dasharray="4 3"');
  b += S.text(20, gy + 16, 'guest: the linear memory of cat (65,536 bytes)', 'lbl mut');
  const cw = 19.6, cx = 66;
  // the path at 0
  b += S.text(20, gy + 40, '0', 'mut', 'start', S.mono);
  path.forEach((c, i) => { b += S.rect(cx + i * cw, gy + 28, cw, 18, 'f-fill'); b += S.text(cx + i * cw + cw / 2, gy + 41, show(c), '', 'middle', S.mono + ' font-size="10"'); });
  b += S.text(cx + path.length * cw + 8, gy + 41, `the path: ${path.length} bytes, copied in`, 'mut');
  b += S.text(cx + path.length * cw + 8, gy + 53, `by open(${open.args.join(', ')}) → ${open.result}`, 'mut', 'start', S.mono + ' font-size="10"');
  // the message at 64
  b += S.text(20, gy + 66, '64', 'mut', 'start', S.mono);
  b += S.rect(cx, gy + 54, 210, 18, 'f-fill'); b += S.text(cx + 6, gy + 67, '"cat: cannot open\\n"', '', 'start', S.mono + ' font-size="10"');
  b += S.text(cx + 218, gy + 67, '17 bytes, written only if open fails', 'mut');
  // the buffer at 1024: 64 cells in two rows of 32
  const bx = 66, bw = 18.6, by = gy + 88;
  b += S.text(20, by + 13, String(ptr), 'acc', 'start', S.mono);
  b += S.text(20, by + 33, String(ptr + 32), 'mut', 'start', S.mono);
  out.forEach((c, i) => { const x = bx + (i % 32) * bw, y = by + Math.floor(i / 32) * 20; b += S.rect(x, y, bw, 18, 'f-sel acc', 'stroke-width="0.6"'); b += S.text(x + bw / 2, y + 13, show(c), 'acc', 'middle', S.mono + ' font-size="10"'); });
  b += S.text(bx, by + 54, `the buffer: bytes ${ptr} to ${ptr + len - 1}; ${ptr} + ${len} = ${ptr + len} ≤ 65,536, so the range check passes`, 'acc');
  // the boundary
  const ky = 236;
  b += S.line(12, ky - 12, 668, ky - 12, 'mut dash', 1);
  b += S.text(668, ky - 16, 'boundary', 'mut', 'end');
  // kernel side: descriptor table
  b += S.text(20, ky + 14, 'kernel: the process’s descriptor table', 'lbl mut');
  read.table.forEach((t, i) => { const y = ky + 24 + i * 18; b += S.text(24, y + 12, String(i), i === fd ? 'acc b' : 'mut', 'start', S.mono); b += S.rect(40, y, 230, 16, i === fd ? 'f-sel acc' : 'f-fill', i === fd ? 'stroke-width="1"' : ''); b += S.text(46, y + 12, t, i === fd ? 'acc' : '', 'start', S.mono + ' font-size="10"'); });
  // the file, with the 64 bytes that were read
  const fx = 300, file = TREE['/home/ada/notes.txt'];
  for (let i = 0; i < file.length; i++) b += S.rect(fx + i * 2.1, ky + 6, 2.1, 16, i < out.length ? 'f-acc' : 'f-fill2', 'stroke-width="0"');
  b += S.text(fx, ky + 40, `kernel: /home/ada/notes.txt (${file.length} bytes)`, 'lbl mut');
  b += S.text(fx, ky + 58, `bytes 0–${out.length - 1} are read; the position moves from 0 to ${out.length}`, 'mut');
  b += S.text(fx, ky + 74, 'copy-out: the kernel writes them into the checked range', 'acc');
  b += S.text(fx, ky + 90, `bytes copied so far: ${path.length} in + ${out.length} out = ${read.copied}`, '', 'start', S.mono + ' font-size="10"');
  // the arrow: from the bytes read up to the buffer
  b += S.arrow(fx + 100, ky + 4, bx + 500, by + 40, 'acc', 1.4);
  return S.svg(680, ky + 104, b);
};
if (require.main === module) process.stdout.write(module.exports());
