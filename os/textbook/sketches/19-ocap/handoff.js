// handoff.js — Alice (on K1) gives Bob (on K2) her reference to Carol (on K3); Bob then calls Carol three times.
// With mode = handoff, K1 deposits a gift at K3 and K2 withdraws it, so Bob's calls go straight to K3. With
// mode = proxy, K1 exports its own import of Carol and relays every call. `slow` sets the latency of the K1–K3 link;
// `crash` makes K1 fail at that tick (−1: never). Each step is one tick; the kernels' tables are drawn as they are.
const { handoff } = require('book:lib/os10');
const D = require('book:lib/draw');
const C = D.C;
const desc = (x) => (x === null ? '' : 'data' in x ? (x.data >= 32 && x.data < 127 ? `'${String.fromCharCode(x.data)}'` : String(x.data)) : 'import' in x ? `e${x.import}` : 'export' in x ? `e${x.export}` : 'answer' in x ? `q${x.answer}` : 'gift' in x ? 'gift' : `broken ${x.broken}`);
const NAMES = { 1: 'take', 2: 'next' };
const label = (m) => (m.op === 'deliver' ? `${desc(m.to)}.${NAMES[m.method]}(${m.cap ? desc(m.cap) : ''})` : m.op === 'resolve' ? `q${m.answer} = ${desc(m.value)}` : m.op === 'deposit' ? 'deposit gift' : m.op === 'withdraw' ? 'withdraw gift' : m.op === 'drop' ? 'drop' : 'finish');

exports.meta = {
  title: 'Third-party handoff',
  chapter: '19',
  about: 'Alice gives Bob a reference to Carol across three kernels, by handoff or through a proxy, and Bob calls Carol three times.',
  size: [640, 420],
  params: {
    mode: { value: 'handoff', options: ['handoff', 'proxy'] },
    slow: { value: 5, min: 1, max: 30, step: 1, label: 'latency of the K1–K3 link' },
    crash: { value: -1, min: -1, max: 60, step: 1, label: 'K1 fails at this tick (−1: never)' },
    step: { value: -1, min: -1, max: 120, step: 1, label: 'tick (−1 plays)' },
    rate: { value: 4, min: 1, max: 20, step: 1, label: 'ticks per second' },
  },
};

exports.setup = ({ params }) => {
  const r = handoff({ handoff: params.mode === 'handoff', slow: params.slow, crash: params.crash >= 0 ? params.crash : null, record: true });
  const n = Math.max(r.bob.ended ?? 0, ...r.net.log.map((e) => e.at)) + 2;
  return { r, n };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, r = S.r;
  const k = D.stepAt(env, S.n, env.params.rate);
  D.clear(ctx, w, h);
  D.text(ctx, `OS-10 · ${env.params.mode === 'handoff' ? 'third-party handoff' : 'proxy through K1'}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `t = ${k}`, w - 12, 20, { align: 'right', bold: true, mono: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  const fr = [...r.net.frames].reverse().find((f) => f.t <= k && f.text === 'tick') || r.net.frames[0];
  const box = { K1: [190, 40, 260, 104], K2: [12, 222, 252, 166], K3: [376, 222, 252, 166] };
  // the visible part of each link: from the edge of one box to the edge of the other
  const ends = { 'K1-K2': [[230, 144], [160, 222]], 'K1-K3': [[410, 144], [480, 222]], 'K2-K3': [[264, 300], [376, 300]] };
  const seg = (a, b) => { const key = [a, b].sort().join('-'), [p, q] = ends[key]; return a < b ? [p, q] : [q, p]; };
  const who = { K1: 'alice', K2: 'bob', K3: 'carol' };
  const centre = (K) => [box[K][0] + box[K][2] / 2, box[K][1] + box[K][3] / 2];
  const down = r.net.events.find((e) => /severed/.test(e.text) && e.t <= k);
  // links, and the messages on them
  for (const [a, b] of [['K1', 'K2'], ['K1', 'K3'], ['K2', 'K3']]) {
    const [[x1, y1], [x2, y2]] = seg(a, b);
    const dead = a === 'K1' && down;
    ctx.setLineDash(dead ? [4, 3] : []); D.rule(ctx, x1, y1, x2, y2, dead ? C.acc : C.hair); ctx.setLineDash([]);
  }
  for (const K of Object.keys(box)) {
    const [x, y, bw, bh] = box[K], T = fr.tables[K], p = fr.procs[who[K]];
    D.box(ctx, x, y, bw, bh, C.fill, K === 'K1' && down ? C.acc : C.hair);
    D.text(ctx, `${K} · ${who[K]}`, x + 8, y + 17, { bold: true });
    const done = p.status === 'exited';
    D.text(ctx, done ? 'exited' : p.waiting ? p.waiting.replace('wait', 'waits on') : p.status, x + bw - 8, y + 17, { align: 'right', size: 10, color: C.mut });
    let yy = y + 34;
    const fit = (s2) => { ctx.font = `9.5px ${D.MONO}`; let t = s2; while (ctx.measureText(t).width > bw - 16 && t.length > 4) t = t.slice(0, -2) + '…'; return t; };
    const line = (s2, c = C.ink) => { if (yy < y + bh - 4) D.text(ctx, fit(s2), x + 8, yy, { mono: true, size: 9.5, color: c }); yy += 13; };
    if (who[K] === 'bob') line(`printed "${p.output}"`, C.acc);
    for (const [hh, d] of T.procs[who[K]] || []) line(`h${hh}: ${d.replace(/^promise: (\S+) (q\d+)$/, 'promise, $1 $2')}`);
    for (const [peer, s] of Object.entries(T.sessions)) {
      if (s.exports.length) line(`exports to ${peer}: ${s.exports.map(([pp, d, c]) => `e${pp} ${d} ×${c}`).join(', ')}`);
      if (s.imports.length) line(`imports from ${peer}: ${s.imports.map(([pp]) => `e${pp}`).join(' ')}`);
      const qs = s.questions.filter(([, st]) => st === 'pending');
      if (qs.length) line(`questions to ${peer}: ${qs.map(([pp]) => `q${pp}`).join(' ')}`);
    }
    for (const [id, f] of T.gifts) line(`gift ${id} for ${f}`, C.acc);
  }
  const flying = r.net.log.filter((e) => e.sent <= k && k < e.at && !(e.lost && down && down.t <= k) && e.msg.op !== 'finish' && e.msg.op !== 'drop');
  const count = {};
  for (const e of flying) {
    const [[x1, y1], [x2, y2]] = seg(e.from, e.to), f = (k - e.sent + 0.5) / (e.at - e.sent);
    const x = x1 + f * (x2 - x1), y = y1 + f * (y2 - y1), key = [e.from, e.to].sort().join(), j = (count[key] = (count[key] || 0) + 1) - 1;
    const hot = e.msg.op === 'deposit' || e.msg.op === 'withdraw' || (e.msg.cap && 'gift' in e.msg.cap);
    ctx.fillStyle = hot ? C.acc : C.ink; ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill();
    const flat = key === 'K2,K3', left = !flat && (e.from === 'K2' || e.to === 'K2');
    D.text(ctx, label(e.msg), flat ? x : x + (left ? -6 : 6), flat ? y - 8 - j * 12 : y - 6 + j * 12, { size: 9.5, mono: true, color: hot ? C.acc : C.ink, align: flat ? 'center' : left ? 'right' : 'left' });
  }
  // footer
  D.rule(ctx, 0, h - 26, w, h - 26, C.hair);
  const relayed = r.net.log.filter((e) => e.sent <= k && (e.from === 'K1' || e.to === 'K1') && e.msg.op === 'deliver' && e.msg.method === 2).length;
  D.text(ctx, `next() messages through K1 so far: ${relayed}`, 12, h - 9, { mono: true, size: 10.5 });
  if (r.bob.ended !== undefined && r.bob.ended <= k) D.text(ctx, `bob printed "${r.bob.output}" at t = ${r.bob.ended}`, w - 12, h - 9, { align: 'right', color: C.acc, bold: true });
};
