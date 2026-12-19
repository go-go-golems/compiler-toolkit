// authority.js — which files a process can name under each personality of OS-1. The tree is shaded by reachable(),
// which tries every path of up to four components (names in the tree, '.' and '..', with and without a leading '/');
// the panel on the right shows what the kernel's own lookup returns for one path.
const { reachable, posixLookup, handleLookup, TREE, ERRNAME } = require('book:lib/os1');
const D = require('book:lib/draw');
const C = D.C;

const HOME = { ada: '/home/ada', bob: '/home/bob', home: '/home', root: '/' };
const FILE = { notes: '/home/ada/notes.txt', todo: '/home/ada/todo.txt', diary: '/home/bob/diary.txt', motd: '/etc/motd' };
// the name a program would write for `to`, starting from directory `from`: absolute, or relative with '..' where needed
function nameFor(from, to, form) {
  if (form === 'absolute') return to;
  const a = from.split('/').filter(Boolean), b = to.split('/').filter(Boolean);
  let i = 0; while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...Array(a.length - i).fill('..'), ...b.slice(i)].join('/');
}
const ROWS = [['/', 0, '/'], ['etc', 1, '/etc'], ['motd', 2, '/etc/motd'], ['home', 1, '/home'], ['ada', 2, '/home/ada'], ['notes.txt', 3, '/home/ada/notes.txt'], ['todo.txt', 3, '/home/ada/todo.txt'], ['bob', 2, '/home/bob'], ['diary.txt', 3, '/home/bob/diary.txt']];

exports.meta = {
  title: 'OS-1 authority explorer',
  chapter: '3',
  about: 'Shades the files a process can reach under each personality of OS-1, from every path of up to four components, and shows what the kernel returns for one path.',
  size: [640, 360],
  params: {
    personality: { value: 'handles', options: ['posix', 'handles'] },
    home: { value: 'ada', options: ['ada', 'bob', 'home', 'root'], label: 'home: /home/ada, /home/bob, /home or /; the working directory (POSIX) or handle 0 (handles)' },
    target: { value: 'diary', options: ['notes', 'todo', 'diary', 'motd'], label: 'the file the program tries to name' },
    form: { value: 'relative', options: ['relative', 'absolute'], label: 'how it names it' },
  },
};

exports.setup = ({ params }) => {
  const home = HOME[params.home], path = nameFor(home, FILE[params.target], params.form);
  const R = reachable(params.personality, { home });
  const r = params.personality === 'posix' ? posixLookup(home, path, TREE) : handleLookup(home, path, TREE);
  return { R, r, home, path };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, p = { ...env.params, home: S.home, path: S.path };
  D.clear(ctx, w, h);
  D.text(ctx, `OS-1 · ${p.personality === 'posix' ? 'POSIX personality: open(path)' : 'handle personality: open_at(0, path)'}`, 12, 20, { bold: true, size: 13 });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  D.label(ctx, `the tree, from ${p.home}`, 12, 50);
  const hit = typeof S.r === 'string' ? S.r : null;
  ROWS.forEach(([name, depth, path], i) => {
    const y = 72 + i * 26, x = 16 + depth * 22, file = path in TREE, reach = file && S.R.files.has(path), isHome = path === p.home;
    if (file) D.box(ctx, x - 4, y - 14, 120, 20, reach ? C.fill2 : C.paper, path === hit ? C.acc : C.hair);
    D.text(ctx, name + (file || name === '/' ? '' : '/'), x, y, { mono: true, bold: !file, color: path === hit ? C.acc : C.ink });
    if (isHome) D.text(ctx, p.personality === 'posix' ? '← working directory' : '← handle 0, the preopen', x + 58, y, { size: 10, color: C.mut });
    if (file) D.text(ctx, reach ? S.R.files.get(path) : 'no path opens it', x + 124, y, { mono: reach, size: 10, color: C.mut });
  });
  // the one path
  const x = 400;
  D.label(ctx, 'the kernel looks up one path', x, 50);
  D.text(ctx, p.personality === 'posix' ? `open("${p.path}")` : `open_at(0, "${p.path}")`, x, 74, { mono: true, bold: true });
  if (hit) D.text(ctx, `opens ${hit}`, x, 96, { color: C.acc, bold: true });
  else D.text(ctx, `→ ${S.r} ${ERRNAME[S.r]}`, x, 96, { color: C.acc, bold: true, mono: true });
  const why = hit ? 'the path resolves to a file'
    : S.r === -22 && p.personality === 'handles' && (p.path.startsWith('/') || p.path.split('/').includes('..')) ? ['refused before any lookup:', 'absolute paths and ".." are not names', 'under open_at'] : S.r === -2 ? 'no such file' : 'not a file';
  [].concat(why).forEach((t, i) => D.text(ctx, t, x, 118 + i * 15, { color: C.mut }));
  D.label(ctx, 'reachable', x, 196);
  D.text(ctx, `${S.R.files.size} of ${Object.keys(TREE).length} files`, x, 216, { bold: true });
  D.text(ctx, `from ${S.R.tried.toLocaleString('en-US')} paths tried`, x, 232, { color: C.mut });
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  D.text(ctx, 'shaded: some path opens the file; the name beside it is the shortest', 12, h - 16, { color: C.mut });
};
