// Figure 1.2 — the 103 bytes of the hello module, grouped by section, as lib/wat.js assembles them (and as wabt does:
// checks/01-virtual.js compares the two). The two bytes of the call to the import are drawn in the accent.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), P = require('book:lib/programs');
module.exports = () => {
  const { bytes, map } = wat.withMap(P.hello);
  const per = 16, cw = 25, ch = 19, x0 = 24, y0 = 34;
  const secOf = new Array(bytes.length).fill('header');
  for (const s of map.sections) for (let i = s.start; i < s.end; i++) secOf[i] = s.name;
  const call = map.funcs[0].instrs.find((i) => i.op === 'call');
  const SHADE = { header: 'f-fill', type: 'f-fill2', import: 'f-paper', function: 'f-fill2', memory: 'f-paper', export: 'f-fill2', code: 'f-paper', data: 'f-fill2' };
  const cls = (name) => SHADE[name] || 'f-paper';
  let b = S.text(x0, 18, 'offset', 'lbl mut');
  for (let c = 0; c < per; c++) b += S.text(x0 + 44 + c * cw + cw / 2, 18, c.toString(16), 'mut', 'middle', S.mono);
  for (let i = 0; i < bytes.length; i++) {
    const row = Math.floor(i / per), col = i % per, x = x0 + 44 + col * cw, y = y0 + row * ch;
    if (col === 0) b += S.text(x0, y + 13, '0x' + (row * per).toString(16).padStart(2, '0'), 'mut', 'start', S.mono);
    const inCall = i >= call.at && i < call.end;
    b += S.rect(x, y, cw, ch, inCall ? 'f-sel acc' : cls(secOf[i]), inCall ? 'stroke-width="1"' : 'stroke="currentColor" stroke-width="0.4"');
    b += S.text(x + cw / 2, y + 13, bytes[i].toString(16).padStart(2, '0'), inCall ? 'acc' : '', 'middle', S.mono);
  }
  // the legend: each section with its byte range, in the order of the file
  const lx = x0 + 44 + per * cw + 22; let ly = y0 + 2;
  const what = { header: 'magic \\0asm, version 1', type: 'function signatures', import: 'os.putc: the one import', function: 'signature of each function', memory: 'one memory, 1 page', export: '"_start"', code: 'the function body', data: '"hello\\n" at address 0' };
  const parts = [{ name: 'header', start: 0, end: 8 }, ...map.sections];
  for (const s of parts) {
    b += S.rect(lx, ly, 14, 12, cls(s.name)); b += S.text(lx + 20, ly + 10, s.name, 'b');
    b += S.text(lx + 74, ly + 10, `0x${s.start.toString(16)}–0x${(s.end - 1).toString(16)} (${s.start}–${s.end - 1})`, 'mut', 'start', S.mono + ' font-size="10"');
    b += S.text(lx + 20, ly + 24, what[s.name] || '', 'mut');
    ly += 33;
  }
  b += S.rect(lx, ly, 14, 12, 'f-sel acc', 'stroke-width="1"'); b += S.text(lx + 20, ly + 10, `call $putc: 10 00 at 0x${call.at.toString(16)}–0x${(call.end - 1).toString(16)}`, 'acc');
  return S.svg(680, Math.max(y0 + Math.ceil(bytes.length / per) * ch, ly + 16) + 6, b);
};
if (require.main === module) process.stdout.write(module.exports());
