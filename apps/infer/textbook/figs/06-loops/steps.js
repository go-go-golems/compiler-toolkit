// Walkthrough 6.1: what the innermost statement touches in one step of k, under five schedules.
const S = require('../_svg.js'), { nest } = require('book:lib/loops'), { run } = require('book:lib/looprun');
module.exports = () => {
  const M = 4, K = 6, N = 8, sh = { y: [M, N], a: [M, K], b: [K, N] }, frames = []; const NOTE = {
    'i j k': 'One result at a time. Each step reads one number of a and one of b, and the next number of b is a row further down.', 'i k j': 'The loops over j and k are exchanged. A step still computes one term, but the next one uses the neighbour in b and the neighbour in y.', 'i jj:4 k j': 'The columns are divided into tiles of four, and the loop over a tile is innermost. Four sums grow together.',
    'i jj:4 k j:vector': 'The four copies become one vector instruction. One number of a is copied into four places, and four neighbours of b are loaded at once.', 'ii:2 jj:4 k i:unroll j:vector': 'Two rows are unrolled as well. Two numbers of a are used, and the four numbers of b are loaded once and used twice.' };
  for (const sch of Object.keys(NOTE)) {
    const log = [], k = nest('y[i,j] = sum(k) a[i,k] * b[k,j]', sh, sch); run(k, { y: new Float32Array(M * N), a: new Float32Array(M * K), b: new Float32Array(K * N) }, (buf, at, kind, st) => log.push({ buf, at, kind }));
    // one step of k = 2 in the first tile
    const wide = /4 k j/.test(sch) || /vector/.test(sch), rows = /unroll/.test(sch) ? 2 : 1, now = { y: [], a: [], b: [] }; for (let r = 0; r < rows; r++) { now.a.push(r * K + 2); for (let c = 0; c < (wide ? 4 : 1); c++) { now.y.push(r * N + c); if (!r) now.b.push(2 * N + c); } } if (sch === 'i k j' || sch === 'i j k') { now.y = [1]; now.b = [2 * N + 1]; }
    const next = sch === 'i j k' ? { b: [3 * N + 1], a: [3] } : sch === 'i k j' ? { b: [2 * N + 2], y: [2] } : { b: now.b.map((v) => v + N), a: now.a.map((v) => v + 1) };
    const grid = (X, Y, R, C, name) => { let s = S.text(X, Y - 8, name, 'b'); for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const at = r * C + c, hot = (now[name] || []).includes(at), nx = (next[name] || []).includes(at); s += `<rect x="${X + c * 22}" y="${Y + r * 22}" width="21" height="21" class="${hot ? 'f-acc' : nx ? 'f-sel' : 'f-fill2'}"/>`; } return s; };
    const count = log.filter((l) => l.kind === 'read').length; let s = S.text(14, 20, sch, 'b') + grid(14, 96, M, N, 'y') + S.text(204, 146, '=', '', 'middle') + grid(226, 96, M, K, 'a') + S.text(372, 146, '·', '', 'middle') + grid(396, 52, K, N, 'b'); s += S.text(14, 208, 'red: this step', 'acc') + S.text(110, 208, 'light: the next step', 'mut') + S.text(660, 208, `${count} numbers loaded in all`, 'mut', 'end'); frames.push({ svg: S.svg(680, 216, s), caption: NOTE[sch] });
  } return { title: 'The same product, five schedules', frames };
};
