// Figure 9.2 — four name spaces over one disk, each listed as the process sees it (Namespace.tree, two levels).
// A name in red resolves to a different file, or to a file system other than the disk, than the same name does in
// the base name space; a name in the base column that a process cannot name at all is simply absent there.
const S = require('../_svg.js');
const P = require('book:lib/programs-09');
module.exports = () => {
  const N = P.names();
  const cols = [['base', 'base: the disk, /dev from cons'], ['ada', 'Ada: /usr and /bin rebound'], ['bob', 'Bob: /usr rebound'], ['guest', 'guest: an empty root']];
  const sameAs = (q, r) => { const b = N.base.walk(q); return !b.error && b.union[0].fs === r.union[0].fs && b.union[0].ino === r.union[0].ino && b.union.length === r.union.length; };
  let b = '', maxRows = 0;
  cols.forEach(([name, title], ci) => {
    const x = 16 + ci * 166, ns = N[name], rows = ns.tree('/', 2);
    b += S.text(x, 18, title, 'b');
    rows.forEach((t, i) => {
      const y = 40 + i * 15, r = ns.walk(t.path), diff = !sameAs(t.path, r);
      const label = '  '.repeat(t.depth) + t.path.split('/').pop() + (t.kind === 'dir' ? '/' : '');
      b += S.text(x + t.depth * 12, y, label.trim(), diff ? 'acc' : t.kind === 'dir' ? '' : 'mut', 'start', S.mono + ' font-size="10"');
      const note = t.union > 1 ? `union of ${t.union}` : t.from !== 'disk' ? t.from : '';
      if (note) b += S.text(x + 150, y, note, diff ? 'acc' : 'mut', 'end', 'font-size="9"');
    });
    maxRows = Math.max(maxRows, rows.length);
  });
  const H = 40 + maxRows * 15 + 12;
  b += S.text(16, H, 'one disk, four processes: what a process cannot name it cannot open', 'mut');
  return S.svg(680, H + 8, b);
};
if (require.main === module) process.stdout.write(module.exports());
