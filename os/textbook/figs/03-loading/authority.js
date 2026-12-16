// Figure 3.4 — what one program can reach under each personality, computed by reachable() over every path of up to
// four components (names in the tree, '.' and '..', with and without a leading '/'), from Ada's home directory.
const S = require('../_svg.js');
const { reachable, posixLookup, handleLookup, TREE, ERRNAME } = require('book:lib/os1');

const ROWS = [['/', 0, 'dir'], ['etc', 1, 'dir'], ['motd', 2, '/etc/motd'], ['home', 1, 'dir'], ['ada', 2, 'dir'], ['notes.txt', 3, '/home/ada/notes.txt'], ['todo.txt', 3, '/home/ada/todo.txt'], ['bob', 2, 'dir'], ['diary.txt', 3, '/home/bob/diary.txt']];
const TARGET = '/home/bob/diary.txt';

module.exports = () => {
  const home = '/home/ada';
  const panels = [
    { title: 'POSIX personality: open(path)', p: 'posix', x: 16, tries: ['/home/bob/diary.txt', '../bob/diary.txt'], look: (s) => posixLookup(home, s, TREE) },
    { title: 'handle personality: open_at(0, path)', p: 'handles', x: 352, tries: ['../bob/diary.txt', '/home/bob/diary.txt'], look: (s) => handleLookup(home, s, TREE) },
  ];
  let b = '';
  for (const P of panels) {
    const R = reachable(P.p, { home });
    b += S.text(P.x, 18, P.title, 'b');
    b += S.text(P.x, 34, `${R.tried.toLocaleString('en-US')} paths tried; ${R.files.size} of ${Object.keys(TREE).length} files reachable`, 'mut');
    ROWS.forEach(([name, depth, path], i) => {
      const y = 52 + i * 22, x = P.x + 6 + depth * 18, isFile = path !== 'dir', hit = isFile && R.files.has(path), target = path === TARGET;
      if (i) b += S.line(P.x + 6 + (depth - 1) * 18 + 4, y - 8, P.x + 6 + (depth - 1) * 18 + 4, y + 7, 'hair', 1) + S.line(P.x + 6 + (depth - 1) * 18 + 4, y + 7, x - 2, y + 7, 'hair', 1);
      if (isFile) b += S.rect(x, y - 3, 92, 18, hit ? (target ? 'f-sel acc' : 'f-fill2') : target ? 'f-paper acc' : 'f-paper', target ? 'stroke-width="1"' : '');
      b += S.text(x + 5, y + 10, name + (isFile || name === '/' ? '' : '/'), target ? 'acc' : isFile ? '' : 'b', 'start', S.mono + ' font-size="10.5"');
      if (P.p === 'handles' && name === 'ada') b += S.text(x + 40, y + 10, 'handle 0: the preopen', 'mut', 'start', 'font-size="10"');
      if (hit) b += S.text(x + 98, y + 10, R.files.get(path), target ? 'acc' : 'mut', 'start', S.mono + ' font-size="10"');
      else if (isFile) b += S.text(x + 98, y + 10, 'no path opens it', target ? 'acc' : 'mut', 'start', 'font-size="10"');
    });
    // what snoop's own attempts return
    const yt = 52 + ROWS.length * 22 + 8;
    b += S.text(P.x, yt, 'snoop tries', 'lbl mut');
    P.tries.forEach((s, j) => { const r = P.look(s); b += S.text(P.x, yt + 16 + j * 15, `${s}  →  ${typeof r === 'number' ? `${String(r).replace('-', '−')} ${ERRNAME[r]}` : 'opens ' + r}`, 'acc', 'start', S.mono + ' font-size="10"'); });
  }
  b += S.line(336, 10, 336, 290, 'hair', 1);
  return S.svg(680, 300, b);
};
if (require.main === module) process.stdout.write(module.exports());
