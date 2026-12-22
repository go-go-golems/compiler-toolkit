// Figure 14.2: the same blocks with positions: from an allocator at run time, and from the plan.
const S = require('../_svg.js'), F = require('book:lib/final'), M = require('book:lib/memory');
module.exports = () => {
  const p = F.program(), W = 22.6, X = (t) => 58 + t * W, scale = 150 / 245760; let s = '', y0 = 26;
  for (const [title, method] of [['an allocator that is asked while the engine runs', M.atRunTime], ['planned', M.improved]]) {
    const q = M.planOf(p, { method, share: false }), H = q.arena * scale, Y = (a) => y0 + H - a * scale; s += S.text(58, y0 - 8, `${title}: ${Math.round(q.arena / 1024)} KB`, 'b');
    q.ids.forEach((i, k) => { const b = p.blocks[i], [f, t] = q.lives[k], work = b.kind === 'workspace', h = b.bytes * scale; s += S.rect(X(f), Y(q.pos[k] + b.bytes), X(t + 1) - X(f), h, i === 5 ? 'f-acc' : work ? 'f-fill' : 'f-ink'); if (h > 9) { const m = b.name.match(/^(\w) of convolution (\d)/), r = b.name.match(/^result of (\w)\w* ?(\w* ?)(\d?)/), n = m ? m[1] : b.name.startsWith('result of conv') ? b.name.slice(-1) : b.name.startsWith('result of matrix') ? `m${b.name.slice(-1)}` : ''; s += `<text x="${S.r((X(f) + X(t + 1)) / 2)}" y="${S.r(Y(q.pos[k] + b.bytes / 2) + 4)}" text-anchor="middle" font-size="10"${i === 5 || !work ? ' style="fill:var(--paper,#fff)" class="b"' : ''}>${n}</text>`; } });
    s += S.line(X(0), Y(0), X(27), Y(0)) + S.line(X(0) - 4, Y(q.needed.bytes), X(27) + 4, Y(q.needed.bytes), 'acc dash'); if (method === M.atRunTime) s += S.text(X(27), Y(q.needed.bytes) - 5, `needed at once: ${q.needed.bytes / 1024} KB`, 'acc', 'end'); s += S.text(52, Y(0) + 3, '0', 'mut', 'end') + S.text(52, Y(q.arena) + 8, `${Math.round(q.arena / 1024)} KB`, 'mut', 'end'); y0 += H + 36;
  }
  s += S.text(58, y0 - 14, 'call 1', 'mut') + S.text(X(27), y0 - 14, 'call 27', 'mut', 'end') + S.text(340, y0 - 14, 'time →', 'mut', 'middle'); return S.svg(690, y0 - 6, s);
};
