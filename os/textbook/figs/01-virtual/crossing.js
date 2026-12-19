// Walkthrough 1.1 — one crossing, frame by frame, from a real run of hello on the teaching machine (os0 with trace).
// Every value drawn (pc, stack, console, counters) is read from the run's events.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), P = require('book:lib/programs'), { os0 } = require('book:lib/os0');
const LINES = require('book:lib/draw').funcLines(P.hello).lines;   // the instruction lines of _start, line i = pc i
module.exports = () => {
  const r = os0(wat(P.hello), { trace: true }), E = r.events;
  const firstCall = E.findIndex((e) => e.crossing);                 // the call that writes 'h'
  const lastCall = E.map((e, k) => (e.crossing ? k : -1)).filter((k) => k >= 0).pop();
  const frame = ({ k, pc, stackAfter, phase, host, note, mark }) => {
    const e = E[k];
    let b = '';
    // listing with the current instruction marked
    b += S.text(16, 16, 'guest: _start', 'lbl mut');
    LINES.forEach((t, i) => { const y = 32 + i * 13; const on = i === pc; if (on) b += S.rect(14, y - 10, 170, 13, 'f-sel acc', 'stroke-width="0"') + S.text(188, y, mark, 'acc', 'start', 'font-size="9"'); b += S.text(18, y, String(i).padStart(2, ' '), 'mut', 'start', S.mono + ' font-size="10"') + S.text(40, y, t, on ? 'acc' : '', 'start', S.mono + ' font-size="10"'); });
    // operand stack
    b += S.text(232, 16, 'operand stack', 'lbl mut');
    const st = stackAfter;
    if (!st.length) b += S.text(232, 40, 'empty', 'mut');
    st.forEach((v, j) => { const y = 26 + (st.length - 1 - j) * 22; b += S.rect(232, y, 86, 20, 'f-fill2') + S.text(275, y + 14, `${v}${v > 31 && v < 127 ? `  '${String.fromCharCode(v)}'` : v === 10 ? "  '\\n'" : ''}`, '', 'middle', S.mono); });
    // the boundary and the host
    b += S.line(336, 8, 336, 236, phase === 'host' ? 'acc' : 'mut dash', phase === 'host' ? 1.6 : 1);
    b += S.text(346, 16, 'host: the monitor', 'lbl mut');
    b += S.text(346, 38, 'console', 'mut');
    b += S.rect(346, 44, 300, 24, 'f-fill') + S.text(354, 60, JSON.stringify(host.console), '', 'start', S.mono);
    b += S.text(346, 92, `steps ${host.steps}`, '', 'start', S.mono) + S.text(470, 92, `crossings ${host.crossings}`, phase === 'host' ? 'acc' : '', 'start', S.mono);
    if (phase === 'host') { b += S.rect(346, 110, 300, 42, 'f-sel acc', 'stroke-width="1"') + S.text(356, 128, 'putc(104) runs in the host;', 'acc') + S.text(356, 143, 'the guest is suspended at pc 9', 'acc'); }
    if (note) b += S.text(346, 176, note, 'mut');
    return S.svg(680, 244, b);
  };
  const ev = (k) => E[k];
  const consoleAt = (k) => 'hello\n'.slice(0, ev(k).out);
  return {
    title: 'One call of putc crosses into the host and back',
    frames: [
      { svg: frame({ k: firstCall - 1, pc: 8, mark: 'next', stackAfter: ev(firstCall - 1).stack, phase: 'guest', host: { console: consoleAt(firstCall - 1), steps: ev(firstCall - 1).steps, crossings: ev(firstCall - 1).crossings }, note: 'next: call $putc, function 0, an import' }),
        caption: `The guest has loaded the first byte and pushed it again with \`local.get $c\`: 104 is the code of \`h\`. The next instruction is \`call $putc\`. Function 0 is the import \`os.putc\`, so this call leaves the instance. ${ev(firstCall - 1).steps} steps so far, and 1 crossing, the monitor's call of \`_start\`.` },
      { svg: frame({ k: firstCall, pc: 8, mark: 'running', stackAfter: [], phase: 'host', host: { console: consoleAt(firstCall), steps: ev(firstCall).steps, crossings: ev(firstCall).crossings } }),
        caption: `The engine pops the argument, saves where the guest stopped, and calls the host function bound to \`os.putc\` with 104. That function appends one byte to the console. This is crossing ${ev(firstCall).crossings}. While it runs, no guest instruction executes.` },
      { svg: frame({ k: firstCall, pc: 9, mark: 'next', stackAfter: ev(firstCall).stack, phase: 'guest', host: { console: consoleAt(firstCall), steps: ev(firstCall).steps, crossings: ev(firstCall).crossings }, note: 'the guest continues where it stopped' }),
        caption: '`putc` returns nothing, so the engine pushes nothing and resumes the guest at pc 9, the instruction after the call, with an empty operand stack. Next, `local.get $p` pushes the address 0 again, and the guest adds 1 to it to move on to the next byte.' },
      { svg: frame({ k: E.length - 1, pc: -1, stackAfter: [], phase: 'guest', host: { console: consoleAt(E.length - 1), steps: r.counters.steps, crossings: r.counters.crossings }, note: 'the function ends: control returns to the monitor' }),
        caption: `Later: five more bytes go out the same way, the last call (step ${lastCall + 1}) writing \`\\n\`. Then \`i32.load8_u\` reads the 0 after the string, \`br_if $done\` leaves both the loop and the block, and the function's \`end\` returns to the monitor: ${r.counters.steps} steps and ${r.counters.crossings} crossings in all.` },
    ],
  };
};
