// lib/draw.js — what the book's sketches share: Kiln's colours for ink on paper, text helpers, and the stepping
// convention (a `step` parameter whose value −1 plays; the sketch reports { n, k } in env.tl).
const C = { ink: '#1a1a1a', mut: '#737373', acc: '#e2001a', fill: '#f6f6f6', fill2: '#e6e6e6', rule: '#ededed', hair: '#d6d6d6', paper: '#ffffff', sel: 'rgba(226,0,26,0.10)' };
const MONO = 'ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace', SANS = 'Arial, Helvetica, "DejaVu Sans", sans-serif';

function text(ctx, s, x, y, o = {}) {
  ctx.font = `${o.bold ? '700 ' : ''}${o.size || 11}px ${o.mono ? MONO : SANS}`;
  ctx.fillStyle = o.color || C.ink; ctx.textAlign = o.align || 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(String(s), x, y);
  return ctx.measureText(String(s)).width;
}
function label(ctx, s, x, y) { return text(ctx, String(s).toUpperCase(), x, y, { size: 9.5, color: C.mut }); }
function box(ctx, x, y, w, h, fill = C.paper, stroke = C.hair) {
  if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); }
}
function clear(ctx, w, h) { ctx.fillStyle = C.paper; ctx.fillRect(0, 0, w, h); }
function rule(ctx, x1, y1, x2, y2, color = C.rule) { ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

// The step convention: −1 plays at `rate` steps per second, with a pause of one second at the end; ≥ 0 pins a step.
function stepAt(env, n, rate = 6) {
  const s = env.params.step;
  const k = s >= 0 ? Math.min(n, Math.round(s)) : Math.min(n, Math.floor((env.t * rate) % (n + rate)));
  if (env.tl) { env.tl.n = n; env.tl.k = k; env.tl.rate = rate; }
  return k;
}

// a colour for a number: black for positive, red for negative, paler for smaller; top is the size drawn darkest
function heat(v, top) {
  const a = Math.min(1, Math.abs(v) / (top || 1));
  return v < 0 ? `rgba(226,0,26,${a.toFixed(3)})` : `rgba(26,26,26,${a.toFixed(3)})`;
}
// a matrix as coloured cells. o: { cell, top, fmt: v => text, mark: (i, j) => colour of a frame, or nothing }
function matrix(ctx, data, M, N, x, y, o = {}) {
  const c = o.cell || 16, top = o.top || Math.max(1e-9, ...Array.from(data, Math.abs));
  for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) {
    const v = data[i * N + j], X = x + j * c, Y = y + i * c;
    ctx.fillStyle = C.paper; ctx.fillRect(X, Y, c, c); ctx.fillStyle = o.color ? o.color(i, j, v) : heat(v, top); ctx.fillRect(X, Y, c, c);
    if (c >= 8) { ctx.strokeStyle = C.hair; ctx.lineWidth = 1; ctx.strokeRect(X + 0.5, Y + 0.5, c - 1, c - 1); }
    if (o.fmt) text(ctx, o.fmt(v, i, j), X + c / 2, Y + c / 2 + 4, { align: 'center', size: o.size || Math.min(11, c / 2.6), color: !o.color && Math.abs(v) / top > 0.55 ? C.paper : C.ink });
  }
  if (c < 8) { ctx.strokeStyle = C.hair; ctx.lineWidth = 1; ctx.strokeRect(x - 0.5, y - 0.5, N * c + 1, M * c + 1); }
  if (o.mark) for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) { const m = o.mark(i, j); if (m) { ctx.strokeStyle = m; ctx.lineWidth = 2; ctx.strokeRect(x + j * c + 1, y + i * c + 1, c - 2, c - 2); } }
}
function arrow(ctx, x1, y1, x2, y2, color = C.ink, width = 1) {
  const a = Math.atan2(y2 - y1, x2 - x1); ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2 - 5 * Math.cos(a), y2 - 5 * Math.sin(a)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - 7 * Math.cos(a - 0.4), y2 - 7 * Math.sin(a - 0.4)); ctx.lineTo(x2 - 7 * Math.cos(a + 0.4), y2 - 7 * Math.sin(a + 0.4)); ctx.fill();
}
// text broken into lines of at most `width`; returns the y after the last line
function para(ctx, s, x, y, width, o = {}) {
  const lead = o.lead || 16; let line = '';
  for (const w of String(s).split(' ')) { ctx.font = `${o.bold ? '700 ' : ''}${o.size || 11}px ${o.mono ? MONO : SANS}`; if (line && ctx.measureText(line + ' ' + w).width > width) { text(ctx, line, x, y, o); y += lead; line = w; } else line = line ? line + ' ' + w : w; }
  if (line) { text(ctx, line, x, y, o); y += lead; } return y;
}
const inside = (m, x, y, w, h) => m.x >= x && m.x < x + w && m.y >= y && m.y < y + h;
const seeded = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// 10 raised to n, as text
const pow10 = (n) => '10' + String(n).replace(/[-0-9]/g, (d) => (d === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[+d]));

module.exports = { C, MONO, SANS, text, label, box, clear, rule, stepAt, heat, matrix, arrow, para, inside, seeded, pow10 };
