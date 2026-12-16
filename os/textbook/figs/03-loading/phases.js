// Figure 3.1 — OS-1's loader on nine programs: one row per program, one column per phase. Each refused program stops
// in the phase whose check it fails, with the loader's own message; cat passes every phase and _start is called.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat');
const { OS1 } = require('book:lib/os1');
const P3 = require('book:lib/programs-03');

const PHASES = ['decode', 'validate', 'link', 'allocate', 'start'];
function wrap(s, n) { const out = []; let line = ''; for (const w of s.split(' ')) { if (line && (line + ' ' + w).length > n) { out.push(line); line = w; } else line = line ? line + ' ' + w : w; } if (line) out.push(line); return out; }

module.exports = () => {
  const os = new OS1();
  const rows = [{ name: 'cat', bytes: wat(P3.cat()) }, ...P3.refused.map((e) => ({ name: e.name, bytes: P3.bytes(wat, e) }))].map((r) => {
    const res = os.spawn(r.bytes, { personality: 'posix', name: r.name });
    return { ...r, res, stop: res.status === 'refused' ? PHASES.indexOf(res.phase) : PHASES.length,
      msg: res.status === 'refused' ? res.error : `_start called: ${res.output.length} bytes of notes.txt to the console` };
  });
  const x0 = 16, nx = 92, cw = 52, mx = nx + (PHASES.length + 1) * cw + 12, rh = 30, y0 = 40;
  let b = '';
  b += S.text(x0, y0 - 14, 'program', 'lbl mut');
  [...PHASES, '_start'].forEach((p, i) => b += S.text(nx + i * cw + cw / 2, y0 - 14, p, 'lbl mut', 'middle'));
  b += S.text(mx, y0 - 14, 'the loader says', 'lbl mut');
  rows.forEach((r, k) => {
    const y = y0 + k * rh, ok = r.stop === PHASES.length, acc = ok ? 'acc' : '';
    if (k) b += S.line(x0, y - 3, 664, y - 3, 'hair', 1);
    b += S.text(x0, y + 15, r.name, ok ? 'acc b' : 'b', 'start', S.mono);
    for (let i = 0; i <= PHASES.length; i++) {
      const x = nx + i * cw + 4, w = cw - 8;
      if (i < r.stop) b += S.rect(x, y + 3, w, 16, ok ? 'f-sel acc' : 'f-fill2', ok ? 'stroke-width="1"' : '');
      else if (i === r.stop && !ok) { b += S.rect(x, y + 3, w, 16, 'f-paper'); b += S.line(x + w / 2 - 6, y + 5, x + w / 2 + 6, y + 17, 'ink', 1.4) + S.line(x + w / 2 + 6, y + 5, x + w / 2 - 6, y + 17, 'ink', 1.4); }
      else if (i === PHASES.length && ok) b += S.rect(x, y + 3, w, 16, 'f-sel acc', 'stroke-width="1"');
    }
    const lines = wrap(r.msg, 52).slice(0, 2);
    lines.forEach((t, j) => { b += S.text(mx, y + (lines.length === 1 ? 15 : 9 + j * 12), t, ok ? 'acc' : '', 'start', 'font-size="10"'); });
  });
  const H = y0 + rows.length * rh + 8;
  b += S.text(x0, H + 8, 'filled: phase passed;  ×: the phase that refused the program;  red: the one program that runs', 'mut', 'start', 'font-size="10"');
  return S.svg(680, H + 18, b);
};
if (require.main === module) process.stdout.write(module.exports());
