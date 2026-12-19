// pipeline.js — the race of Chapter 19: the same walk of `depth` lookups and one read, run on OS-10 twice, waiting for
// every answer (top) and pipelining (bottom). Each step is one tick of simulated time. Messages in flight are drawn on
// the link between K1 (the client, walk) and K2 (the directory server, dirs) at the point they have reached.
const { walk } = require('book:lib/os10');
const D = require('book:lib/draw');
const C = D.C;
const NAMES = { 1: 'lookup', 2: 'read' };
const desc = (x) => (x === null ? '' : 'data' in x ? (x.data >= 32 && x.data < 127 ? `'${String.fromCharCode(x.data)}'` : String(x.data)) : 'import' in x ? `e${x.import}` : 'export' in x ? `e${x.export}` : 'answer' in x ? `q${x.answer}` : '?');
const label = (m) => (m.op === 'deliver' ? `${desc(m.to)}.${NAMES[m.method]} → q${m.answer}` : m.op === 'resolve' ? `q${m.answer} = ${desc(m.value)}` : m.op === 'drop' ? `drop e${m.exports[0]}` : `${m.op} q${m.answer}`);

exports.meta = {
  title: 'Promise pipelining race',
  chapter: '19',
  about: 'The same walk through a chain of remote directories, waiting for every answer (top) and pipelining (bottom), tick by tick.',
  size: [640, 420],
  params: {
    depth: { value: 3, min: 0, max: 8, step: 1, label: 'lookups before the read' },
    latency: { value: 5, min: 1, max: 10, step: 1, label: 'link latency (ticks, one way)' },
    sever: { value: -1, min: -1, max: 100, step: 1, label: 'the link fails at this tick (−1: never)' },
    step: { value: -1, min: -1, max: 200, step: 1, label: 'tick (−1 plays)' },
    rate: { value: 4, min: 1, max: 20, step: 1, label: 'ticks per second' },
  },
};

exports.setup = ({ params }) => {
  const sever = params.sever >= 0 ? params.sever : null;
  const runs = [false, true].map((pipelined) => walk({ depth: params.depth, latency: params.latency, pipelined, record: true, sever }));
  const n = Math.max(...runs.map((r) => r.client.ended)) + params.latency;
  return { runs, n };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, L = env.params.latency;
  const k = D.stepAt(env, S.n, env.params.rate);
  D.clear(ctx, w, h);
  D.text(ctx, `OS-10 · walk of depth ${env.params.depth}, latency ${L}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `t = ${k}`, w - 12, 20, { align: 'right', bold: true, mono: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  S.runs.forEach((r, i) => {
    const y0 = 36 + i * 190, pipelined = i === 1;
    D.label(ctx, pipelined ? 'pipelined: each lookup is sent to the previous promise' : 'waiting: each lookup waits for the previous answer', 12, y0 + 10);
    // the state at tick k: the last frame at or before k
    const fr = [...r.net.frames].reverse().find((f) => f.t <= k && f.text === 'tick') || r.net.frames[0];
    const c = fr.procs.walk;
    const kx = 12, kw = 150, sx = w - 162;
    D.box(ctx, kx, y0 + 20, kw, 96, C.fill, C.hair); D.box(ctx, sx, y0 + 20, 150, 96, C.fill, C.hair);
    D.text(ctx, 'K1 · walk', kx + 8, y0 + 38, { bold: true });
    const done = r.client.ended <= k;
    const st = done ? `done, printed '${r.client.output}'${r.client.output === '!' ? ' (broken)' : ''}` : k < 0 ? 'starting' : c.waiting ? `waiting (${c.waiting})` : 'running';
    D.text(ctx, st, kx + 8, y0 + 56, { color: done ? C.acc : c.waiting ? C.mut : C.ink });
    D.text(ctx, `steps ${done ? r.client.machine.counters.steps : c.steps}`, kx + 8, y0 + 76, { mono: true, size: 10.5 });
    D.text(ctx, `crossings ${done ? r.client.machine.counters.crossings : c.crossings}`, kx + 8, y0 + 92, { mono: true, size: 10.5 });
    const q = (fr.tables.K1.sessions.K2 || { questions: [] }).questions;
    D.text(ctx, `questions open ${q.filter(([, s]) => s === 'pending').length}`, kx + 8, y0 + 108, { mono: true, size: 10.5 });
    D.text(ctx, 'K2 · dirs', sx + 8, y0 + 38, { bold: true });
    const ex = (fr.tables.K2.sessions.K1 || { exports: [] }).exports, an = (fr.tables.K2.sessions.K1 || { answers: [] }).answers;
    D.text(ctx, `exports ${['e0', ...ex.map(([p]) => 'e' + p)].join(' ')}`, sx + 8, y0 + 56, { mono: true, size: 10.5 });
    D.text(ctx, `answers ${an.length ? an.map(([p]) => 'q' + p).join(' ') : 'none'}`, sx + 8, y0 + 74, { mono: true, size: 10.5 });
    D.text(ctx, fr.procs.dirs.waiting === 'recv' ? 'waiting in recv' : 'serving', sx + 8, y0 + 92, { color: C.mut });
    // the link and the messages on it
    const lx1 = kx + kw + 10, lx2 = sx - 10, mid = y0 + 68;
    D.rule(ctx, lx1, mid, lx2, mid, C.hair);
    const cut = env.params.sever >= 0 && k >= env.params.sever;
    if (cut) { ctx.setLineDash([4, 3]); D.rule(ctx, lx1, mid, lx2, mid, C.acc); ctx.setLineDash([]); D.text(ctx, `link failed at t = ${env.params.sever}`, (lx1 + lx2) / 2, mid + 16, { align: 'center', color: C.acc, size: 10 }); }
    const flying = r.net.log.filter((e) => e.sent <= k && k < e.at && !(e.lost && cut) && (e.msg.op === 'deliver' || e.msg.op === 'resolve'));
    const fwd = flying.filter((e) => e.from === 'K1'), back = flying.filter((e) => e.from === 'K2');
    const put = (list, dir) => list.forEach((e, j) => {
      const f = (k - e.sent + 0.5) / (e.at - e.sent), x = dir > 0 ? lx1 + f * (lx2 - lx1) : lx2 - f * (lx2 - lx1), y = mid + dir * (-14 - j * 13);
      ctx.fillStyle = e.msg.op === 'resolve' && 'data' in e.msg.value ? C.acc : C.ink; ctx.beginPath(); ctx.arc(x, mid + dir * -4, 3, 0, 7); ctx.fill();
      D.text(ctx, e.text, x, y, { size: 10, mono: true, align: 'center', color: e.msg.op === 'resolve' && 'data' in e.msg.value ? C.acc : C.ink });
    });
    put(fwd, 1); put(back, -1);
    const sent = r.net.log.filter((e) => e.sent <= k && (e.msg.op === 'deliver' || e.msg.op === 'resolve')).length;
    D.text(ctx, `messages sent so far: ${sent}`, kx, y0 + 134, { mono: true, size: 10.5, color: C.mut });
    const ok = r.client.output !== '!';
    D.text(ctx, done ? (ok ? `done at t = ${r.elapsed}: ${r.roundTrips} round trip${r.roundTrips === 1 ? '' : 's'} of ${2 * L} ticks` : `every promise still pending broke at t = ${r.elapsed}`) : `round trips completed: ${Math.floor(k / (2 * L))}`, kx, y0 + 150, { mono: true, size: 10.5, color: done ? C.acc : C.mut });
    if (i === 0) D.rule(ctx, 0, y0 + 164, w, y0 + 164, C.rule);
  });
};
