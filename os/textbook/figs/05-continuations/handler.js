// Figure 5.4 — a system call as an effect: a sequence diagram of a real OS-2 run (lib/os2.js) of upper and a ticker,
// with the input "h" arriving at tick 200. Rows are the kernel's log events in order, labelled with their ticks.
const S = require('../_svg.js');
const P = require('book:lib/programs'), P5 = require('book:lib/programs-05'), { os2 } = require('book:lib/os2');
const run = () => os2([{ name: 'upper', src: P.upper }, { name: 'ticker', src: P5.ticker('a', 3) }], { input: [[200, 'h']] });
module.exports = () => {
  const r = run(), L = r.log;
  const col = { upper: 110, kernel: 320, ticker: 510, input: 630 };
  let b = '';
  for (const [k, x] of Object.entries(col)) { b += S.text(x, 18, k === 'kernel' ? 'kernel (the handler)' : k === 'input' ? 'input' : `${k} (guest)`, 'b', 'middle'); }
  const first = (pred) => L.find(pred), at = (e) => e.clock;
  const block = first((e) => e.kind === 'block'), trun = first((e) => e.kind === 'run' && e.pid === 2), tend = first((e) => e.kind === 'end' && e.pid === 2);
  const idle = first((e) => e.kind === 'idle'), inp = first((e) => e.kind === 'input'), wake = first((e) => e.kind === 'wake' && e.pid === 1);
  const resume = L.find((e) => e.kind === 'run' && e.pid === 1 && e.clock > 0), H = r.out.find((o) => o.pid === 1), uend = first((e) => e.kind === 'end' && e.pid === 1);
  const yields = L.filter((e) => e.kind === 'yield' && e.pid === 2).length;
  const rows = [
    [at(block), 'upper', 'kernel', 'getc(): perform the effect', true],
    [at(block), 'kernel', 'kernel', 'no byte: file the continuation, a suspended Machine, under the input', false],
    [at(trun), 'kernel', 'ticker', 'run the next process in the run queue', false],
    [at(tend), 'ticker', 'kernel', `writes aaa, yields ${yields} times, ends`, false],
    [at(idle), 'kernel', 'kernel', `every process waits: idle until tick ${inp.clock}`, false],
    [at(inp), 'input', 'kernel', 'h arrives', false],
    [at(wake), 'kernel', 'kernel', 'take the continuation from the waiting list', false],
    [at(resume), 'kernel', 'upper', 'resume(104): getc returns h', true],
    [H.at, 'upper', 'kernel', `putc(${H.c}): H`, false],
    [at(uend), 'upper', 'kernel', 'getc() returns −1 (input ended); _start returns', false],
  ];
  for (const x of Object.values(col)) b += S.line(x, 26, x, 40 + rows.length * 30, 'hair', 1);
  rows.forEach(([t, from, to, label, red], i) => {
    const y = 46 + i * 30, x1 = col[from], x2 = col[to];
    b += S.text(16, y + 4, `tick ${t}`, 'mut', 'start', S.mono + ' font-size="10"');
    if (from === to) { b += S.rect(x1 - 5, y - 6, 10, 12, 'f-fill2') + S.text(x1 + 12, y + 4, label, '', 'start', 'font-size="10"'); }
    else { b += S.arrow(x1, y, x2 + (x2 > x1 ? -4 : 4), y, red ? 'acc' : 'ink', red ? 1.6 : 1); b += S.text((x1 + x2) / 2, y - 5, label, red ? 'acc' : '', 'middle', 'font-size="10"'); }
  });
  return S.svg(680, 52 + rows.length * 30, b);
};
module.exports.run = run;
if (require.main === module) process.stdout.write(module.exports());
