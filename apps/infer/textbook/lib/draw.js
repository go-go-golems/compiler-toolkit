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


module.exports = { C, MONO, SANS, text, label, box, clear, rule, stepAt };
