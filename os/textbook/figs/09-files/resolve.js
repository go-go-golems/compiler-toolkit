// Figure 9.1 — path resolution, from the real MemFS and name spaces of lib/programs-09.js. Top: /home/ada/notes.txt
// in the base name space, one lookup per component, each in a directory's entries (name → inode number). Bottom: the
// same file reached as /usr/notes.txt in Ada's name space, where the mount table replaces /usr with /home/ada.
const S = require('../_svg.js');
const P = require('book:lib/programs-09');
module.exports = () => {
  const N = P.names(), fs = N.root;
  const dirBox = (x, y, title, ino, hot, w = 128) => {
    const names = fs.readdir(ino);
    let b = S.rect(x, y, w, 20 + names.length * 15 + 6, 'f-paper') + S.text(x + 6, y + 14, title, 'b');
    names.forEach((n, i) => {
      const yy = y + 34 + i * 15, on = n === hot;
      if (on) b += S.rect(x + 2, yy - 11, w - 4, 15, 'f-sel', 'stroke="none"');
      b += S.text(x + 8, yy, n, on ? 'acc' : '', 'start', S.mono + ' font-size="10"') + S.text(x + w - 8, yy, fs.lookup(ino, n), on ? 'acc' : 'mut', 'end', S.mono + ' font-size="10"');
    });
    return { b, h: 26 + names.length * 15, rowY: (n) => y + 30 + names.indexOf(n) * 15 };
  };
  let b = S.text(16, 18, 'base name space: /home/ada/notes.txt', 'lbl mut');
  const r = N.base.walk('/home/ada/notes.txt');
  const xs = [16, 176, 336], parts = ['home', 'ada', 'notes.txt'];
  let ino = fs.root, prev = null;
  r.steps.forEach((s, i) => {
    const title = i === 0 ? `inode ${s.ino}: /` : `inode ${s.ino}: ${parts[i - 1]}`;
    const d = dirBox(xs[i], 30, title, s.ino, s.name);
    b += d.b;
    b += S.text(xs[i] + 64, 30 + d.h + 16, `lookup ${i + 1}: "${s.name}" → ${s.result}`, 'mut', 'middle', 'font-size="10"');
    if (i < 2) b += S.arrow(xs[i] + 128, d.rowY(s.name), xs[i + 1] - 2, 44, 'ink', 1);
    else b += S.arrow(xs[i] + 128, d.rowY(s.name), 498, 60, 'acc', 1.2);
  });
  const file = r.at, st = fs.stat(file.ino), text = new TextDecoder().decode(fs.read(file.ino, 0, 64));
  b += S.rect(500, 30, 164, 64, 'f-sel acc', 'stroke-width="1"') + S.text(508, 46, `inode ${file.ino}: a file`, 'acc b') + S.text(508, 62, `${st.size} bytes, ${st.nlink} link`, 'acc') + S.text(508, 82, JSON.stringify(text).slice(0, 26) + '…', 'mut', 'start', S.mono + ' font-size="9.5"');
  // bottom: Ada's name space
  const y2 = 212, ra = N.ada.walk('/usr/notes.txt');
  b += S.text(16, y2, 'Ada’s name space: /usr/notes.txt', 'lbl mut');
  const d0 = dirBox(16, y2 + 12, `inode ${fs.root}: /`, fs.root, 'usr');
  b += d0.b + S.text(80, y2 + 12 + d0.h + 16, `lookup 1: "usr" → ${ra.steps[0].result}`, 'mut', 'middle', 'font-size="10"');
  b += S.rect(176, y2 + 34, 140, 44, 'f-fill') + S.text(184, y2 + 50, 'mount table', 'b') + S.text(184, y2 + 68, `${ra.steps[0].result} → [${ra.steps[1].ino}] replace`, '', 'start', S.mono + ' font-size="10"');
  b += S.arrow(144, d0.rowY('usr'), 174, y2 + 56, 'ink', 1);
  const d1 = dirBox(336, y2 + 12, `inode ${ra.steps[1].ino}: /home/ada`, ra.steps[1].ino, 'notes.txt');
  b += d1.b + S.text(400, y2 + 12 + d1.h + 16, `lookup 2: "notes.txt" → ${ra.steps[1].result}`, 'mut', 'middle', 'font-size="10"');
  b += S.arrow(316, y2 + 56, 334, y2 + 26, 'ink', 1);
  b += S.arrow(464, d1.rowY('notes.txt'), 560, 96, 'acc', 1.2);
  b += S.text(500, y2 + 40, 'the same inode,', 'acc') + S.text(500, y2 + 56, 'by another name,', 'acc') + S.text(500, y2 + 72, `in ${ra.steps.length} lookups, not 3`, 'acc');
  return S.svg(680, y2 + 12 + Math.max(d0.h, d1.h) + 30, b);
};
if (require.main === module) process.stdout.write(module.exports());
