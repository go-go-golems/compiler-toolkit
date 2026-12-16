// Figure 21.3 — bytes 64 to 95 of bob's instance after two requests served by one instance, from OS-12 runs:
// "alice@example.com" and then "bob", with and without the reset to the snapshot between them.
const S = require('../_svg.js');
const P = require('book:lib/programs-21'), { OS12 } = require('book:lib/os12');
function run(reset) {
  const seen = [];
  const os = new OS12({ start: 'snapshot', keepAlive: 100000, reset, onDone: (r, inst) => seen.push({ input: r.input, output: r.output, mem: inst.m.memory.slice(64, 96), dirty: inst.dirty.size, inst: inst.id }) });
  os.deploy('bob', { src: P.greet, cap: 5000, burst: 1e6 });
  os.submit({ at: 0, tenant: 'bob', input: 'alice@example.com' }); os.submit({ at: 10000, tenant: 'bob', input: 'bob' });
  const rep = os.run();
  return { seen, rep };
}
module.exports = () => {
  const off = run(false), on = run(true), c = 19, x0 = 64;
  const rowsData = [
    ['after alice@example.com', off.seen[0], null],
    ['after bob, no reset', off.seen[1], (i) => i >= 3 && off.seen[1].mem[i] !== 0],
    ['after bob, after a reset', on.seen[1], null],
  ];
  let b = '';
  b += S.text(x0 - 8, 16, 'address', 'mut', 'end'); for (let i = 0; i < 32; i += 4) b += S.text(x0 + i * c + c / 2, 16, 64 + i, 'mut', 'middle');
  rowsData.forEach(([label, s, red], k) => {
    const y = 44 + k * 62;
    b += S.text(x0, y + 0, label, 'lbl mut');
    for (let i = 0; i < 32; i++) {
      const v = s.mem[i], hot = red && red(i);
      b += S.rect(x0 + i * c, y + 6, c, 22, hot ? 'f-sel acc' : v ? 'f-fill2' : 'f-paper', hot ? 'stroke-width="1"' : '');
      if (v) b += S.text(x0 + i * c + c / 2, y + 21, String.fromCharCode(v), hot ? 'acc' : '', 'middle', S.mono);
    }
    b += S.text(x0, y + 44, `response: ${JSON.stringify(s.output).slice(1, -1)}`, red ? 'acc' : 'mut', 'start', S.mono);
  });
  return S.svg(680, 44 + 3 * 62 - 6, b);
};
module.exports.run = run;
if (require.main === module) process.stdout.write(module.exports());
