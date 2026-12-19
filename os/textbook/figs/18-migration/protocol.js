// Walkthrough 18.1 — wc moved from alpha to beta at step 1,000 when beta has a copy of the log, frame by frame from
// a run of lib/os9b.js: capture, manifest, answer, image, checks, rebinding, resumption.
const S = require('../_svg.js');
const F = require('./_lib.js');
const O = require('book:lib/os9b'), P = require('book:lib/programs-18');
module.exports = () => {
  const w = O.world({ replicas: ['/home/ada/log.txt'] }), p = w.alpha.spawn(P.wc()); w.runTo(p, 1000);
  const storeBefore = w.beta.store.size, r = w.migrate(p, 'beta'), L = w.link.log;
  const msg = (type) => L.find((e) => e.kind === 'msg' && e.type === type), val = L.find((e) => e.kind === 'validate');
  const m = { manifest: msg('MANIFEST'), want: msg('WANT'), image: msg('IMAGE'), ack: msg('ACK') };
  const t0 = L.find((e) => e.kind === 'capture').t;
  const rt0 = w.link.counters.roundTrips; w.finish(r.proc); const rtAfter = w.link.counters.roundTrips - rt0;
  const A = { x: 12, w: 220 }, B = { x: 448, w: 220 }, H = 176;
  const frame = ({ left = [], right = [], arrow, hot, note }) => {
    let b = '';
    for (const [X, name, rows] of [[A, 'alpha', left], [B, 'beta', right]]) {
      b += S.rect(X.x, 8, X.w, H - 32, 'f-fill') + S.text(X.x + 8, 24, `node ${name}`, 'b');
      rows.forEach((s, i) => { b += S.text(X.x + 8, 44 + i * 15, s, hot && hot.test(s) ? 'acc' : '', 'start', 'font-size="10"'); });
    }
    if (arrow) { const [x0, x1] = arrow.from === 'alpha' ? [A.x + A.w, B.x] : [B.x, A.x + A.w]; b += F.arrow(x0, 92, x1, 104, arrow.cls || 'ink', 1.4); b += S.text(340, 82, arrow.label, arrow.cls === 'acc' ? 'acc' : '', 'middle', 'font-size="10"'); if (arrow.sub) b += S.text(340, 124, arrow.sub, 'mut', 'middle', 'font-size="10"'); }
    b += S.line(0, H - 16, 680, H - 16, 'hair', 1);
    if (note) b += S.text(668, H - 2, note, 'mut', 'end');
    return S.svg(680, H + 4, b);
  };
  const hs = r.rebound.map((x) => `${x.fd}: ${x.before.kind}${x.before.path ? ' ' + x.before.path : ''} → ${x.how}${x.how === 'local' ? ' on beta' : ' to alpha'}`);
  const at = (e) => `${F.fmt(e.t1 - t0)} µs`;
  return {
    title: 'A migration with content-addressed code',
    frames: [
      { svg: frame({ left: ['wc frozen at step 1,000', `state: ${r.stateSizes.header} + ${r.stateSizes.memory} + ${r.stateSizes.registers} bytes`, `code: ${r.hashes} parts, named by SHA-256`, 'handles 0–2: console; 3: /home/ada/log.txt'], right: [`code store: ${storeBefore} parts`, 'has a copy of /home/ada/log.txt'], note: 'capture' }),
        caption: `\`alpha\` freezes \`wc\` between two instructions and encodes its state: a ${r.stateSizes.header}-byte header, ${r.stateSizes.memory} bytes of changed memory and ${r.stateSizes.registers} bytes of registers, one frame. Its code is three parts, each named by its SHA-256. \`beta\`'s code store is empty.` },
      { svg: frame({ arrow: { from: 'alpha', label: `MANIFEST: ${r.hashes} hashes, ${m.manifest.bytes} bytes`, sub: `arrives at ${at(m.manifest)}` }, left: ['wc frozen at step 1,000'], right: [`code store: ${storeBefore} parts`], note: 'offer the code by name' }),
        caption: `\`alpha\` sends the manifest: the hash of the skeleton and of each function body, 32 bytes each, ${m.manifest.bytes} bytes in all. It sends no code yet.` },
      { svg: frame({ arrow: { from: 'beta', label: `WANT: ${r.missing} hashes, ${m.want.bytes} bytes`, sub: `arrives at ${at(m.want)}` }, left: ['wc frozen at step 1,000'], right: [`missing: all ${r.missing} parts`], note: 'ask for what is missing' }),
        caption: `\`beta\` looks each hash up in its store and answers with the ${r.missing} it lacks, all of them. A node that had run \`wc\` before would answer with none, and the next message would carry no code.` },
      { svg: frame({ arrow: { from: 'alpha', cls: 'acc', label: `IMAGE: ${m.image.bytes} bytes`, sub: `${r.parts.code} code + ${r.parts.state} state + ${r.parts.handles} handles` }, left: ['wc frozen at step 1,000'], right: ['receiving'], note: 'send code, state and handles' }),
        caption: `The image carries the ${r.parts.code} bytes of missing code (each part with its hash and length), the ${r.parts.state}-byte state and the ${r.parts.handles}-byte handle table, ${m.image.bytes} bytes in one message.` },
      { svg: frame({ left: ['wc frozen at step 1,000'], right: ['every part hashes to its name ✓', 'the assembled module validates ✓', 'the state decodes ✓', `validateState: ${val.ok ? 'accepted ✓' : val.error}`], hot: /✓/, note: 'check before running anything' }),
        caption: 'Before any instruction runs, `beta` checks the code (each part hashes to the name it was sent under, and the module it assembles passes WebAssembly validation) and then the state, against that code, with `validateState` (§18.6). A forged state would stop here.' },
      { svg: frame({ arrow: { from: 'beta', label: `ACK, ${m.ack.bytes} bytes`, sub: `the move took ${F.fmt(r.time)} µs` }, left: ['wc gone'], right: ['wc resumed at step 1,000', ...hs], hot: /local/, note: 'rebind and resume' }),
        caption: `\`beta\` rebinds the handles. The log on \`beta\` has the same path and the same hash, so handle 3 becomes a local file at byte 64; the console stays on \`alpha\`. \`wc\` resumes at step 1,000 and finishes with ${rtAfter} more round trips, all of them console output.` },
    ],
  };
};
if (require.main === module) console.log(module.exports().frames.map((f) => f.caption).join('\n'));
