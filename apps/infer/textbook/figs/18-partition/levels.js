// Walkthrough 18.1: a level for every operation, in the order of the graph.
const { S, OPS, box, edge } = require('./_small.js');
const level = []; for (const [i, o] of OPS.entries()) { let l = Math.max(0, ...o.args.map((a) => level[a])); if (l % 2 !== (o.c ? 1 : 0)) l++; level[i] = l; }
module.exports = () => {
  const X = (l) => 70 + (l - 1) * 128, Y = [84, 84, 128, 84, 84, 84], at = OPS.map((_, i) => [X(level[i]), Y[i]]), frames = []; at[2] = [X(1), 132]; const draw = (k, note) => { let s = ''; for (let l = 1; l <= 5; l++) s += S.rect(X(l) - 50, 38, 100, 120, l % 2 ? 'f-fill' : 'f-paper', 'stroke="none"') + S.line(X(l) - 50, 38, X(l) + 50, 38, l % 2 ? 'ink' : 'acc', 1.6) + S.text(X(l), 28, `level ${l}`, l % 2 ? 'b' : 'b acc', 'middle') + S.text(X(l), 174, l % 2 ? 'compiler' : 'library', 'mut', 'middle', 'font-size="10"'); OPS.forEach((o, i) => { if (i < k) for (const a of o.args) s += edge(at[a], at[i]); }); OPS.forEach((o, i) => { if (i < k) s += box(...at[i], o) + (i === k - 1 ? `<rect x="${at[i][0] - 38}" y="${at[i][1] - 19}" width="76" height="38" fill="none" class="ink" stroke-width="1.2" stroke-dasharray="3 3"/>` : ''); }); frames.push({ svg: S.svg(650, 184, s), caption: note }); };
  draw(1, 'a needs only the input, which has level 0. The compiler has the odd levels, so a gets level 1.');
  draw(2, 'b needs a and belongs to the library. The library has the even levels: 2.');
  draw(3, 'c needs a and belongs to the compiler, like a. It can stay on level 1.');
  draw(4, 'd needs b on level 2 and c on level 1. It cannot be lower than 2, and 2 is even: level 3. This is why d does not come into the same part as c.');
  draw(5, 'e needs d and belongs to the library: level 4.');
  draw(6, 'f needs e on level 4 and c on level 1, so it gets level 5. All operations of one level are one part. There are five, and every arrow goes to the right or stays inside a part.'); return { title: 'A level for every operation', frames };
};
