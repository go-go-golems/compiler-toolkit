// Walkthrough 15.1 — replaying upper from its log on the teaching machine, frame by frame; the last frame replays the
// same log against a changed program. Every value is read from the replaying machine (lib/replay15.js).
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), { decode, Machine } = require('book:lib/machine');
const R = require('book:lib/replay15'), P0 = require('book:lib/programs'), D = require('book:lib/draw');
const LINES = D.funcLines(P0.upper).lines;
const CHANGED = P0.upper.replace('i32.const 32\n          i32.sub', 'i32.const 0\n          i32.sub');
const CHANGED_LINES = D.funcLines(CHANGED).lines, CHANGED_AT = CHANGED_LINES.findIndex((t, i) => t !== LINES[i]);
function run(src, log, stopAt) {          // replay until predicate(step event) is true or the run ends
  const mod = decode(wat(src)), cursor = { at: 0 }, calls = [];
  const m = new Machine(mod, R.replayImports(mod, log, cursor, { calls }));
  m.call('_start'); let e = null, error = null;
  try { while (m.running) { e = m.step(); if (stopAt(e, m, cursor)) break; } } catch (x) { error = x.message; }
  return { m, cursor, calls, e, error };
}
function frame(st, log, title, note, lines = LINES, changed = -1) {
  const fr = st.m.frames[0], pc = fr ? fr.pc - (st.error ? 1 : 0) : -1;
  let s = S.text(16, 16, title, 'b');
  // listing
  lines.forEach((t, i) => { const y = 36 + i * 11.4, on = i === pc, ch = i === changed; if (on) s += S.rect(14, y - 9, 150, 11.4, 'f-sel', 'stroke-width="0"'); s += S.text(16, y, String(i).padStart(2, ' '), 'mut', 'start', S.mono + ' font-size="9"') + S.text(34, y, t + (ch ? '   ◂ was i32.const 32' : ''), on || ch ? 'acc' : '', 'start', S.mono + ' font-size="9"' + (ch ? ' font-weight="700"' : '')); });
  // the log, one entry per row, the next one marked
  const lx = 196;
  s += S.text(lx, 32, 'replay log', 'lbl mut');
  log.entries.forEach((e, k) => {
    const col = Math.floor(k / 10), row = k % 10, x = lx + col * 120, y = 50 + row * 17, next = k === st.cursor.at, used = k < st.cursor.at;
    const name = log.names[e.i].split('.')[1];
    s += S.text(x, y, `${String(k).padStart(2, ' ')} ${name}${e.r !== undefined ? ` → ${e.r}` : `(${e.args[0]})`}`, next ? 'acc' : used ? 'mut' : '', 'start', S.mono + ' font-size="10"');
    if (next) s += S.text(x - 4, y, '▸', 'acc', 'end');
  });
  // the guest's output and counters
  const ox = 450;
  s += S.text(ox, 32, 'output the guest computed', 'lbl mut');
  s += S.rect(ox, 40, 214, 22, 'f-fill') + S.text(ox + 6, 55, JSON.stringify(R.outputOf(st.calls)), '', 'start', S.mono);
  s += S.text(ox, 84, `steps ${st.m.counters.steps}`, '', 'start', S.mono) + S.text(ox + 100, 84, `crossings ${st.m.counters.crossings}`, '', 'start', S.mono);
  s += S.text(ox, 102, `log entries used ${st.cursor.at} of ${log.entries.length}`, 'mut');
  if (st.error) { s += S.rect(ox, 116, 214, 52, 'f-sel acc', 'stroke-width="1"'); const words = st.error.split(', '); words.forEach((t, k) => { s += S.text(ox + 6, 132 + k * 14, t + (k < words.length - 1 ? ',' : ''), 'acc'); }); }
  else if (note) note.forEach((t, k) => { s += S.text(ox, 124 + k * 14, t, 'mut'); });
  return S.svg(680, 36 + LINES.length * 11.4 + 6, s);
}
module.exports = () => {
  const host = R.consoleClock({ input: 'Hi, os-0!' }), { log } = R.record(wat(P0.upper), host.imports);
  const getcAt = (n) => (e, m, c) => c.at === n && e.crossing;   // stop just after the n-th entry is consumed
  const first = run(P0.upper, log, getcAt(1)), lower = run(P0.upper, log, getcAt(4)), end = run(P0.upper, log, () => false), bad = run(CHANGED, log, () => false);
  const start = run(P0.upper, log, (e, m) => m.counters.steps >= 1);
  return {
    title: 'Replaying upper from its log',
    frames: [
      { svg: frame(start, log, 'before the first crossing'), caption: `The replayer has the module and the log, and nothing else: no console and no input. The log has ${log.entries.length} entries, one per crossing of the recorded run. The guest has entered its block; the instruction after \`loop\` calls \`getc\`, its first import.` },
      { svg: frame(first, log, `step ${first.m.counters.steps}: getc answered from the log`), caption: `The guest calls \`getc\`. The replayer checks that entry 0 is a call of \`os.getc\` with no arguments, and returns its result, 72, the \`H\` that the console returned when the run was recorded. The guest stores it in \`$c\` and goes on.` },
      { svg: frame(lower, log, `step ${lower.m.counters.steps}: the guest computes its own output`), caption: 'Entry 2 gave the guest 105, an `i`. Entry 3 is the `putc` that followed it in the recording, with the argument 73, `I`. The replayer does not supply that 73: the guest subtracted 32 itself, and the replayer only checked that the argument it computed is the one in the log.' },
      { svg: frame(end, log, `the end: ${end.m.status}`), caption: `The guest has used all ${log.entries.length} entries; the last \`getc\` returned −1 and the loop ended. ${end.m.counters.steps} steps and ${end.m.counters.crossings} crossings, as recorded, and the output it computed is the recorded output.` },
      { svg: frame(bad, log, 'the same log, a changed program', null, CHANGED_LINES, CHANGED_AT), caption: `The same log replayed against a changed \`upper\`: instruction ${CHANGED_AT} is \`i32.const 0\` instead of \`i32.const 32\` (red), so the \`if\` subtracts nothing and letters stay lowercase. The change keeps every instruction, so the run takes the same steps until its second \`putc\`, at step ${bad.m.counters.steps}. That call sends 105 where the log has 73, and the replayer stops with a divergence: this log is not a record of this program.` },
    ],
  };
};
