// Figure 10.4 — revocation through a caretaker and through a membrane, drawn from the handle tables at the end of two
// real runs of P.bootRevoke. Bob reached Carol's endpoint through Alice's gate and asked Carol for a key to her file;
// then Alice shut the gate. An arrow is a key a process holds: solid if it still works, dashed if revoked. Red: the
// key that outlives the revocation.
const S = require('../_svg.js');
const P = require('book:lib/programs-10');
module.exports = () => {
  let b = '';
  ['caretaker', 'membrane'].forEach((kind, c) => {
    const k = P.bootRevoke(kind, 'carol'); k.run();
    const x0 = 16 + c * 336, res = P.results(k, 'bob', 3);
    b += S.text(x0, 18, kind === 'caretaker' ? 'a caretaker G on Bob’s key to Carol' : 'a membrane M on Bob’s key to Carol', 'b');
    const pos = { alice: [x0 + 20, 60], bob: [x0 + 20, 170], carol: [x0 + 220, 60], file: [x0 + 220, 170] };
    const box = (n, label) => { const [x, y] = pos[n]; return S.rect(x, y, 80, 30, 'f-paper') + S.text(x + 40, y + 19, label, 'b', 'middle'); };
    b += box('alice', 'Alice') + box('bob', 'Bob') + box('carol', 'Carol') + box('file', 'secret');
    const bob = k.procs.find((p) => p.name === 'bob'), carol = k.procs.find((p) => p.name === 'carol');
    const edge = (from, to, e, label, dy = 0) => {
      const [x1, y1] = pos[from], [x2, y2] = pos[to], live = k.live(e), leak = live && from === 'bob' && to === 'file';
      const ax = x1 + 40 + (x2 > x1 ? 40 : x2 < x1 ? -40 : 0), ay = y1 + 15 + (y2 > y1 ? 15 : y2 < y1 ? -15 : 0) + dy;
      const bx = x2 + 40 + (x1 > x2 ? 40 : x1 < x2 ? -40 : 0), by = y2 + 15 + (y1 > y2 ? 15 : y1 < y2 ? -15 : 0) + dy;
      let s = S.arrow(ax, ay, bx, by, leak ? 'acc' : live ? 'ink' : 'mut dash', leak ? 1.8 : 1.2);
      const diag = ax !== bx && ay !== by;
      s += S.text((ax + bx) / 2 + (diag ? -12 : 4), (ay + by) / 2 + (diag ? -8 : -6), label + (live ? '' : ' (revoked)'), leak ? 'acc' : live ? '' : 'mut', diag ? 'end' : 'start', 'font-size="10"');
      return s;
    };
    const toCarol = bob.handles.find((e) => e && e.obj.name === 'carol'), toFile = bob.handles.find((e) => e && e.obj.name === '/home/carol/secret');
    b += edge('bob', 'carol', toCarol, `via ${toCarol.via.map((g) => g.label).join(', ')}`);
    b += edge('carol', 'file', carol.handles[1], 'read+xfer');
    b += edge('bob', 'file', toFile, toFile.via.length ? `via ${toFile.via.map((g) => g.label).join(', ')}` : 'direct', 6);
    b += S.text(pos.alice[0] + 86, 80, `holds the gate ${kind === 'caretaker' ? 'G' : 'M'}: shut`, 'mut', 'start', 'font-size="10"');
    const fmt = (v) => (v < 0 ? '−' + -v : String(v));
    b += S.text(x0, 228, `Bob after the revocation: read → ${res[1] >= 0 ? `${res[1]} bytes` : fmt(res[1])}, get → ${fmt(res[2])}`, res[1] >= 0 ? 'acc' : '', 'start', S.mono + ' font-size="10.5"');
  });
  b += S.line(338, 8, 338, 236, 'hair', 1);
  return S.svg(680, 240, b);
};
if (require.main === module) process.stdout.write(module.exports());
