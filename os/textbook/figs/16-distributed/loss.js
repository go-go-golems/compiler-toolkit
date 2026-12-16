// Figure 16.4 — one WRITE from alpha to beta in four runs with chosen messages lost, drawn from the logs of
// lib/net16.js: (a) the call is lost; (b) the reply is lost, at least once; (c) the same, at most once; (d) the server
// crashes after running the call and before replying.
const S = require('../_svg.js');
const F = require('./_lib.js');
const N = require('book:lib/net16');
const enc = (s) => new TextEncoder().encode(s);
function scenario(kind) {
  const opts = { protocol: kind === 'b' ? 'at-least-once' : 'at-most-once' };
  if (kind === 'a') opts.drop = [3];                 // messages 1 and 2 open the file; 3 is the WRITE call
  if (kind === 'b' || kind === 'c') opts.drop = [4]; // 4 is its reply
  const w = N.world(opts);
  if (kind === 'd') w.net.crash = { node: 'beta', after: 2, downFor: 3000 };
  const con = { kind: 'console', node: 'alpha' }, rec = { handles: [con, con, con] };
  w.alpha.exec(rec, 'open', [], enc('/home/ada/journal.txt'));
  const t0 = w.net.clock, i0 = w.net.log.length;
  const r = w.alpha.exec(rec, 'write', [3], enc('entry\n'));
  const lines = (new TextDecoder().decode(Uint8Array.from(w.beta.files.get('/home/ada/journal.txt'))).match(/entry\n/g) || []).length;
  return { log: w.net.log.slice(i0), t0, t1: w.net.clock, result: r.result, lines };
}
const TITLES = { a: ['(a) call lost', 'at most once'], b: ['(b) reply lost', 'at least once'], c: ['(c) reply lost', 'at most once'], d: ['(d) server crashes', 'at most once'] };
module.exports = () => {
  let b = ''; const top = 52, sc = 0.06, PW = 164, span = 5300;
  ['a', 'b', 'c', 'd'].forEach((kind, i) => {
    const s = scenario(kind), x0 = 8 + i * PW, XA = x0 + 36, XB = x0 + 114, Y = (t) => top + (t - s.t0) * sc;
    b += S.text(x0 + 4, 14, TITLES[kind][0], 'b') + S.text(x0 + 4, 28, TITLES[kind][1], 'mut');
    b += S.text(XA, 44, 'alpha', 'mut', 'middle') + S.text(XB, 44, 'beta', 'mut', 'middle');
    const yEnd = top + span * sc;
    b += S.line(XA, top - 2, XA, yEnd, 'hair', 1) + S.line(XB, top - 2, XB, yEnd, 'hair', 1);
    for (const e of s.log) {
      if (e.kind === 'msg') {
        const [xa, xb] = e.from === 'alpha' ? [XA, XB] : [XB, XA];
        if (e.lost) { const xm = (xa + xb) / 2, ym = (Y(e.t0) + Y(e.t1)) / 2; b += S.line(xa, Y(e.t0), xm, ym, 'acc dash', 1) + F.cross(xm, ym, 4); }
        else b += F.arrow(xa, Y(e.t0), xb, Y(e.t1), 'ink', 1, 5);
        const lab = e.type === 'call' ? (e.attempt ? `call again` : `WRITE call`) : `reply ${e.result}`;
        b += S.text((xa + xb) / 2 + (e.from === 'alpha' ? -4 : 4), (Y(e.t0) + Y(e.t1)) / 2 - 6, lab, e.lost ? 'acc' : '', 'middle', 'font-size="9"');
      } else if (e.kind === 'exec') {
        const stale = e.result === N.ERR.ESTALE;
        b += `<circle cx="${S.r(XB)}" cy="${S.r(Y(e.t))}" r="3" class="${stale ? 'f-mut' : 'f-acc'}"/>` + S.text(XB + 6, Y(e.t) + 4, stale ? 'old epoch' : 'runs', stale ? 'mut' : 'acc', 'start', 'font-size="9"');
      } else if (e.kind === 'duplicate') {
        b += `<circle cx="${S.r(XB)}" cy="${S.r(Y(e.t))}" r="3" class="f-paper" stroke="currentColor" stroke-width="0.8"/>` + S.text(XB + 6, Y(e.t) - 2, 'duplicate:', 'mut', 'start', 'font-size="9"') + S.text(XB + 6, Y(e.t) + 9, 'saved reply', 'mut', 'start', 'font-size="9"');
      } else if (e.kind === 'timeout') {
        b += S.line(XA - 6, Y(e.t), XA + 6, Y(e.t), 'mut', 1) + S.text(XA - 8, Y(e.t) + 3, 'timeout', 'mut', 'end', 'font-size="8"');
      } else if (e.kind === 'crash') {
        b += F.cross(XB, Y(e.t) + 18, 5, 'acc') + S.text(XB + 8, Y(e.t) + 22, 'crash', 'acc', 'start', 'font-size="9"');
      } else if (e.kind === 'restart') {
        b += S.line(XB - 6, Y(e.t), XB + 6, Y(e.t), 'ink', 1.4) + S.text(XB + 8, Y(e.t) + 3, 'restart', '', 'start', 'font-size="9"');
      }
    }
    if (kind === 'd') { const c = s.log.find((e) => e.kind === 'crash'), rs = s.log.find((e) => e.kind === 'restart') || { t: c.t + 3000 }; b += S.line(XB, Y(c.t) + 26, XB, Y(rs.t) - 4, 'acc dot', 2); }
    b += S.text(x0 + 4, yEnd + 16, `result ${s.result}`, s.result < 0 ? 'acc' : '', 'start', 'font-size="10"');
    b += S.text(x0 + 4, yEnd + 30, `lines written ${s.lines}`, s.lines !== 1 || s.result < 0 ? 'acc' : '', 'start', 'font-size="10"');
  });
  return S.svg(680, top + span * sc + 38, b);
};
module.exports.scenario = scenario;
if (require.main === module) process.stdout.write(module.exports());
