// Walkthrough 14.1: five blocks, first with an allocator, then with the largest first.
const S = require('../_svg.js'), M = require('book:lib/memory'), { NAMES, sizes, life } = require('book:lib/five');
module.exports = () => {
  const X0 = 90, W = 90, U = 13, Y0 = 212, frames = [], need = M.needed(sizes, life).bytes;
  const draw = (at, shown, now, note, k) => { let s = S.text(14, 20, k, 'lbl mut'); for (let t = 0; t < 5; t++) s += S.line(X0 + t * W, 28, X0 + t * W, Y0, 'hair') + S.text(X0 + (t + 0.5) * W, Y0 + 16, `call ${t + 1}`, 'mut', 'middle'); s += S.line(X0, Y0, X0 + 5 * W, Y0) + S.line(X0 - 6, Y0 - need * U, X0 + 5 * W + 6, Y0 - need * U, 'acc dash') + S.text(X0 + 5 * W + 10, Y0 - need * U + 4, `${need} KB`, 'acc'); for (let u = 0; u <= 14; u += 2) s += S.text(X0 - 8, Y0 - u * U + 4, u, 'mut', 'end', 'font-size="10"'); for (const b of shown) { const [f, e] = life[b], x = X0 + f * W + 1, w = (e - f + 1) * W - 2, y = Y0 - (at[b] + sizes[b]) * U; s += S.rect(x, y, w, sizes[b] * U, b === now ? 'f-acc' : 'f-fill') + `<text x="${x + w / 2}" y="${S.r(y + sizes[b] * U / 2 + 4)}" text-anchor="middle" class="b"${b === now ? ' style="fill:#fff"' : ''}>${NAMES[b]}, ${sizes[b]} KB</text>`; } frames.push({ svg: S.svg(620, 236, s), caption: note }); };
  const run = M.atRunTime(sizes, life), plan = M.largestFirst(sizes, life), A = 'as the engine runs', B = 'planned, the largest first';
  draw(run, [0, 1, 3], 0, 'Call 1 needs A, B and D. The allocator puts one above the other, from 0 to 8.', A);
  draw(run, [0, 1, 3, 2], 2, 'Before call 3, B and D have been given back. C goes to the first gap that is large enough, just above A.', A);
  draw(run, [0, 1, 3, 2, 4], 4, `Before call 4, A is given back. That leaves a gap of 5 KB below C, and E needs 6. So E goes on top, and the arena ends at ${M.total(sizes, run)} KB.`, A);
  draw(plan, [4], 4, 'Now with a plan. All five are known before anything runs. The largest, E, is placed first, at 0.', B);
  draw(plan, [4, 0], 0, 'A is next. It never lives at the same time as E, so it may take the same bytes.', B);
  draw(plan, [4, 0, 2], 2, 'C lives together with A and with E. It has to go above both.', B);
  draw(plan, [4, 0, 2, 1, 3], 1, `B and D fit above A, below and beside C. The arena ends at ${M.total(sizes, plan)} KB. That is as much as calls 4 and 5 need anyway, so no plan can do better.`, B);
  return { title: 'Five blocks', frames };
};
