// figs/19-ocap/_seq.js — a sequence diagram of OS-10 messages, drawn from a network log (lib/os10.js Net.log):
// one lifeline per kernel, time downwards, one arrow per message from (sender, sent) to (receiver, arrival).
// Messages sent at the same tick on the same link are fanned out by a few pixels so that each stays visible. A label
// sits beside the sender's lifeline ('from'), beside the receiver's ('to') or above the arrow's middle ('mid'); side
// labels are pushed down where they would overlap the label above them on the same side of the same lifeline.
const S = require('../_svg.js');

function seq({ x, y, w, h, log, lanes, at, tmax, title, hot = () => false, label = (e) => e.text, place = () => 'from', ticks = 10, laneNames = {}, gap = 11 }) {
  let b = '';
  const X = {}; lanes.forEach((k, i) => { X[k] = at ? x + at[i] : x + 20 + (i * (w - 40)) / Math.max(1, lanes.length - 1); });
  const T = (t) => y + 34 + (t / tmax) * (h - 44);
  if (title) b += S.text(x, y + 2, title, 'lbl mut');
  for (const k of lanes) {
    b += S.text(X[k], y + 22, laneNames[k] || k, 'b', 'middle');
    b += S.line(X[k], y + 28, X[k], y + h, 'mut', 1);
  }
  for (let t = 0; t <= tmax; t += ticks) b += S.line(x - 2, T(t), x + 3, T(t), 'mut', 1) + S.text(x - 4, T(t) + 3.5, t, 'mut', 'end', 'font-size="9"');
  const fan = {}, last = {}, labels = [];
  for (const e of log) {
    if (!(e.from in X) || !(e.to in X)) continue;
    const key = `${e.from}>${e.to}@${e.sent}`, k = (fan[key] = (fan[key] ?? -1) + 1);
    const y1 = T(e.sent) + k * 3, y2 = T(e.at) + k * 3, x1 = X[e.from], x2 = X[e.to], right = x2 > x1;
    const isHot = hot(e), cls = isHot ? 'acc' : e.lost ? 'mut dash' : 'ink';
    b += S.arrow(x1, y1, x2 + (right ? -2 : 2), y2, cls, isHot ? 1.4 : 0.9);
    if (e.lost) b += S.text((x1 + x2) / 2, (y1 + y2) / 2 + 3, '×', 'acc', 'middle');
    const txt = label(e, k), where = place(e); if (!txt || !where) continue;
    const tc = isHot ? 'acc' : '';
    if (where === 'mid') { b += S.text((x1 + x2) / 2, (y1 + y2) / 2 - 4, txt, tc, 'middle', 'font-size="9.5"'); continue; }
    const lx = where === 'from' ? x1 : x2, ly0 = where === 'from' ? y1 : y2;
    const leftOfLane = where === 'from' ? right : !right;   // the label goes on the side away from the arrow
    labels.push({ side: `${where === 'from' ? e.from : e.to}${leftOfLane ? '<' : '>'}`, x: lx + (leftOfLane ? -5 : 5), y: ly0 + 3.5, txt, tc, anchor: leftOfLane ? 'end' : 'start' });
  }
  labels.sort((a, b2) => a.y - b2.y);
  for (const l of labels) { const ly = Math.max(l.y, (last[l.side] ?? -1e9) + gap); last[l.side] = ly; b += S.text(l.x, ly, l.txt, l.tc, l.anchor, 'font-size="9.5"'); }
  return { svg: b, X, T };
}
module.exports = { seq };
