// Figure 20.5 — pre-initialization of rot13. Top: the two modules, section by section, drawn to scale from the
// assembler's map: the original (input) and the module preinit writes after running wizer.initialize once (output).
// Bottom: the steps each takes on the teaching machine to translate the same 12 bytes, and the module size.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), P = require('book:lib/programs-20'), { preinit } = require('book:lib/os11'), { os0 } = require('book:lib/os0');
const INPUT = 'Hello, Amber';
module.exports = () => {
  const pre = preinit(P.rot13), A = wat.withMap(P.rot13), B = wat.withMap(pre.src);
  const ra = os0(A.bytes, { input: INPUT }), rb = os0(B.bytes, { input: INPUT });
  let b = '';
  const X = (n) => 110 + (n / 500) * 470;
  const strip = (y, title, map, len) => {
    b += S.text(16, y + 16, title, 'b');
    b += S.rect(X(0), y, X(8) - X(0), 24, 'f-paper') + S.text(X(0) + 2, y - 4, 'header', 'mut', 'start', 'font-size="9"');
    for (const s of map.sections) {
      const hot = s.name === 'data';
      b += S.rect(X(s.start), y, X(s.end) - X(s.start), 24, hot ? 'f-sel acc' : s.name === 'code' ? 'f-fill2' : 'f-fill', hot ? 'stroke-width="1"' : '');
      if (X(s.end) - X(s.start) > 34) b += S.text((X(s.start) + X(s.end)) / 2, y + 16, `${s.name} ${s.end - s.start}`, hot ? 'acc' : '', 'middle', 'font-size="9.5"');
    }
    b += S.text(X(len) + 6, y + 16, `${len} bytes`, 'mut', 'start', 'font-size="10"');
  };
  b += S.text(16, 16, 'input: rot13.wasm', 'lbl mut');
  strip(28, 'original', A.map, A.bytes.length);
  b += S.arrow(X(150), 58, X(150), 92, 'ink', 1);
  b += S.text(X(150) + 8, 72, `preinit: run wizer.initialize once (${pre.steps.toLocaleString('en-US')} steps, no import may be called),`, '', 'start', 'font-size="10"');
  b += S.text(X(150) + 8, 86, `then write the non-zero bytes of memory as data segments: ${pre.runs.map(([a, c]) => `[${a}, ${c})`).join(' and ')}`, '', 'start', 'font-size="10"');
  b += S.text(16, 108, 'output: the pre-initialized module', 'lbl mut');
  strip(120, 'pre-initialized', B.map, B.bytes.length);
  // steps to translate the input
  const Y0 = 176, SX = (n) => 110 + (n / 7000) * 370;
  b += S.text(16, Y0, `steps to translate "${INPUT}" (${INPUT.length} bytes) on the teaching machine`, 'lbl mut');
  for (const [i, [name, r, hot]] of [['original', ra, false], ['pre-initialized', rb, true]].entries()) {
    const y = Y0 + 12 + i * 26;
    b += S.text(16, y + 13, name, '');
    b += S.rect(SX(0), y, Math.max(2, SX(r.counters.steps) - SX(0)), 18, hot ? 'f-acc' : 'f-ink', 'stroke="none"');
    b += S.text(SX(r.counters.steps) + 6, y + 13, `${r.counters.steps.toLocaleString('en-US')} steps · output ${r.output}`, hot ? 'acc' : '', 'start', 'font-size="10"');
  }
  return S.svg(680, Y0 + 68, b);
};
if (require.main === module) process.stdout.write(module.exports());
