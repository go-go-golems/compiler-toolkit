// Walkthrough 17.1 — the client on alpha gives the server on beta a private reply channel, frame by frame from a
// traced run of OS-9 (lib/scenarios-17.js): both handle tables, who holds each end, and the messages so far.
const S = require('../_svg.js');
const F = require('./_lib.js');
const SC = require('book:lib/scenarios-17');
const NAMES = ['request !', 'request ?', 'reply !', 'reply ?'];
module.exports = () => {
  const os = SC.reply({ trace: true }), T = os.trace, log = os.log;
  const at = (pred) => T.findIndex((s) => pred(log[s.i]));
  const iChan = at((e) => e.kind === 'sys' && e.name === 'chan'), iGive = at((e) => e.kind === 'sys' && e.name === 'give');
  const iTake = at((e) => e.kind === 'wake' && e.pid === 1), iClose = at((e) => e.kind === 'sys' && e.name === 'putc' && e.pid === 2);
  const iEnd = T.length - 1;
  const frame = (k, { hot = [], flying, note }) => {
    const s = T[k]; let b = '';
    const msgs = log.slice(0, s.i + 1).filter((e) => e.kind === 'msg');
    const box = (x, node, pname) => {
      b += S.rect(x, 8, 250, 188, 'f-fill') + S.text(x + 10, 26, `node ${node}`, 'b');
      const p = s.handles.find((h) => h.name === pname);
      b += S.rect(x + 10, 36, 230, 112, 'f-paper') + S.text(x + 18, 54, `${pname}: handle table`, 'b');
      for (let h = 0; h < 3; h++) {
        const id = p.handles[h], y = 74 + h * 22, on = id !== undefined && id !== null;
        b += S.text(x + 18, y, `${h}`, 'mut', 'start', S.mono);
        b += S.text(x + 40, y, on ? `end ${id}: ${NAMES[id]}` : (h < p.handles.length ? 'empty' : ''), on && hot.includes(id) ? 'acc' : on ? '' : 'mut');
      }
      const mine = os.chans.map((c, ci) => ({ ci, made: c.home, loc: s.loc[ci] })).filter((c) => c.loc === node);
      b += S.text(x + 10, 166, 'channel state kept here:', 'mut', 'start', 'font-size="10"');
      b += S.text(x + 10, 182, mine.length ? mine.map((c) => (c.ci === 0 ? 'request' : 'reply')).join(', ') : 'none', '', 'start', 'font-size="10"');
    };
    box(12, 'alpha', 'client'); box(418, 'beta', 'server');
    if (flying !== undefined) { b += F.arrow(268, 80, 412, 100, 'acc', 1.4); b += S.text(340, 74, `END message: end ${flying}`, 'acc', 'middle', 'font-size="10"'); b += S.text(340, 120, 'no process holds it', 'acc', 'middle', 'font-size="10"'); }
    b += S.text(340, 150, `${msgs.length} message${msgs.length === 1 ? '' : 's'} so far`, 'mut', 'middle', 'font-size="10"');
    b += S.text(340, 166, `alpha's console: ${JSON.stringify(s.out.alpha)}`, '', 'middle', 'font-size="10"');
    if (note) b += S.text(340, 214, note, 'mut', 'middle');
    return S.svg(680, 222, b);
  };
  const tTake = Math.round(T[iTake].t), tEnd = Math.round(T[iEnd].t);
  return {
    title: 'A reply channel changes hands',
    frames: [
      { svg: frame(1, { note: 'the request channel connects client and server' }), caption: 'At the start the kernel has given the client end 0, the output end of the request channel, and the server end 1, its input end. The request channel was made on `beta`, and its state is kept there, with its one input end.' },
      { svg: frame(iChan, { hot: [2, 3], note: 'chan(16): a new channel, both ends in the client' }), caption: 'The client calls `chan`. The kernel makes a channel on `alpha` and installs its output end as end 2 at handle 1 and its input end as end 3 at handle 2. Its state is kept on `alpha`, with the input end. The server knows nothing of it yet.' },
      { svg: frame(iGive, { flying: 2, note: 'give(0, 1): send-and-lose' }), caption: 'The client calls `give(0, 1)`. Before the call even blocks, the kernel removes end 2 from the client\'s table: handle 1 is now empty. The end travels to `beta` in an 11-byte message, and while it is on the link no process holds it.' },
      { svg: frame(iTake, { hot: [2], note: `take(0) returns 1 at ${F.fmt(tTake)} µs` }), caption: `The server's \`take(0)\` completes at ${F.fmt(tTake)} µs and the kernel installs end 2 at the server's handle 1. The server now holds the output end of a channel whose input end is the client's: the connection structure has changed, as in the π-calculus rule of §17.2. The reply channel's state stays on \`alpha\`, because its input end has not moved.` },
      { svg: frame(iClose, { note: 'close(1) returns −9: the client has nothing there' }), caption: 'The client sends its letter on the request channel, and when that send is acknowledged it tries to close handle 1, where the given end used to be. The kernel answers −9, `EBADF`, and the client writes `-`. Under `alias` the same close would succeed and the client would write `+`.' },
      { svg: frame(iEnd, { note: `done at ${F.fmt(tEnd)} µs: ${log.filter((e) => e.kind === 'msg').length} messages` }), caption: `The server sends \`A\` on end 2; the value message reaches \`alpha\`, where the reply channel's state and its reader are, and the client writes it. The server closes end 2 when its send is acknowledged, at ${F.fmt(tEnd)} µs. At no event of the run did an end have two holders.` },
    ],
  };
};
if (require.main === module) console.log(module.exports().frames.map((f) => f.caption).join('\n'));
