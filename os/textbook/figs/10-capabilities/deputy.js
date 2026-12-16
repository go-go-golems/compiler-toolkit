// Figure 10.2 — the confused deputy, run twice on OS-5. Left: the ACL world; the user asks the compiler to write its
// output to /sysx/bill, and every check the kernel makes passes. Right: the world of keys; the user passes the only
// key it has to the bill, a read-only one, and the compiler's write through it fails. Rows: every authority check the
// kernel made, from its audit log, and the bill's contents after the run.
const S = require('../_svg.js');
const P = require('book:lib/programs-10');
const { names } = require('book:lib/os5');
module.exports = () => {
  const runs = [['acl', '/sysx/bill', 'access lists: compile("prog.f", "/sysx/bill")'], ['cap', 3, 'keys: compile(key 1, key 3)']];
  let b = '', H = 0;
  runs.forEach(([world, out, title], c) => {
    const k = P.bootDeputy(world, out); k.run();
    const x = 16 + c * 336, rows = k.audit.filter((a) => a.op !== 'serve');
    b += S.text(x, 18, title, 'b');
    b += S.text(x, 38, 'who', 'lbl mut') + S.text(x + 66, 38, 'check', 'lbl mut') + S.text(x + 250, 38, 'result', 'lbl mut');
    // keys received by the compiler: the n-th pass becomes the compiler's key (keys it held at spawn) + n
    const compiler = k.procs.find((p) => p.name === 'compiler'), own = world === 'cap' ? 2 : 0; let passed = 0;
    rows.forEach((a, i) => {
      const y = 56 + i * 30, bad = (world === 'acl' && a.what === '/sysx/bill' && a.need === 'w' && i < 4) || a.result < 0;
      const arrow = a.op === 'pass' && a.result === 0 ? `; arrives as the compiler’s key ${own + passed++}` : '';
      b += S.text(x, y, a.proc, '', 'start', 'font-size="10.5"');
      b += S.text(x + 66, y, `${a.op} ${a.what}`, bad ? 'acc' : '', 'start', S.mono + ' font-size="9.5"');
      b += S.text(x + 66, y + 12, `needs ${a.need}; holds ${a.have}${arrow}`, 'mut', 'start', 'font-size="9"');
      b += S.text(x + 250, y, a.result === 0 ? 'allowed' : a.result === -13 ? '−13 EACCES' : `${a.result}`, a.result < 0 ? 'acc' : bad ? 'acc' : '', 'start', 'font-size="10.5"');
    });
    let y = 56 + rows.length * 30 + 8;
    if (world === 'cap') {
      b += S.text(x, y, 'the compiler’s keys after the request', 'lbl mut');
      compiler.handles.forEach((e, j) => { b += S.text(x, y + 16 + j * 13, `${j}: ${e.obj.name} ${names(e.rights)}${j >= own ? ' (received)' : ''}`, '', 'start', S.mono + ' font-size="9.5"'); });
      y += 18 + compiler.handles.length * 13 + 8;
    }
    const bill = k.text('/sysx/bill'), intact = bill.startsWith('ada 3\nbob 5\n');
    b += S.text(x, y, '/sysx/bill afterwards', 'lbl mut');
    bill.split('\n').filter(Boolean).forEach((l, i) => b += S.text(x, y + 18 + i * 14, l, intact ? '' : 'acc', 'start', S.mono + ' font-size="10.5"'));
    b += S.text(x + 150, y + 18, intact ? 'billing records intact' : 'billing records gone', intact ? 'mut' : 'acc');
    H = Math.max(H, y + 24 + bill.split('\n').filter(Boolean).length * 14);
  });
  b += S.line(338, 8, 338, H - 4, 'hair', 1);
  return S.svg(680, H + 6, b);
};
if (require.main === module) process.stdout.write(module.exports());
