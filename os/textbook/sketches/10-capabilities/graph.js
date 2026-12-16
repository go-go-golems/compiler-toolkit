// graph.js — the capability graph of the revocation example on OS-5, as it changes. Bob holds a key to Carol's
// endpoint that passes through Alice's gate; he asks Carol for a key to her file, reads it, asks Alice (who shuts the
// gate), reads again and asks Carol again. Each step is a moment when some process's keys changed or Bob got a result.
const P = require('book:lib/programs-10');
const D = require('book:lib/draw');
const C = D.C;

exports.meta = {
  title: 'Capability graph: caretaker and membrane',
  chapter: '10',
  about: 'Watch who holds which key while Bob obtains a key through a gate and Alice shuts the gate; a caretaker leaves Bob’s direct key alive, a membrane does not.',
  size: [640, 420],
  params: {
    gate: { value: 'caretaker', options: ['caretaker', 'membrane'] },
    step: { value: -1, min: -1, max: 12, step: 1, label: 'moment (−1 plays)' },
    rate: { value: 1, min: 1, max: 4, step: 1, label: 'moments per second' },
  },
};

exports.setup = ({ params }) => {
  const frames = []; let last = '';
  const k = P.bootRevoke(params.gate, 'carol', { probe: (p, kk) => {
    const bob = kk.procs.find((q) => q.name === 'bob'), carol = kk.procs.find((q) => q.name === 'carol');
    if (!bob || !carol) return;
    const edges = [];
    bob.handles.forEach((e, i) => e && edges.push({ from: 'Bob', to: e.obj.name === 'carol' ? 'Carol' : e.obj.name === 'alice' ? 'Alice' : 'secret', h: i, via: e.via.map((g) => g.label), live: kk.live(e) }));
    carol.handles.forEach((e, i) => e && e.obj.kind === 'file' && edges.push({ from: 'Carol', to: 'secret', h: i, via: [], live: kk.live(e) }));
    const res = Array.from({ length: 3 }, (_, i) => new DataView(bob.m.memory.buffer).getInt32(512 + 4 * i, true));
    const sig = JSON.stringify([edges, res]);
    if (sig !== last) { last = sig; frames.push({ edges, res, gateOpen: kk.objects.find((o) => o.kind === 'gate').open, steps: kk.steps(), runner: p.name }); }
  } });
  k.run();
  return { frames };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S, params } = env, F = S.frames;
  const k = D.stepAt(env, F.length - 1, params.rate), f = F[k];
  D.clear(ctx, w, h);
  D.text(ctx, `${params.gate} ${params.gate === 'caretaker' ? 'G' : 'M'} on Bob’s key to Carol`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `moment ${k} of ${F.length - 1} · step ${f.steps}`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  const pos = { Alice: [60, 70], Bob: [60, 250], Carol: [330, 70], secret: [330, 250] };
  for (const [n, [x, y]] of Object.entries(pos)) { D.box(ctx, x, y, 110, 36, C.paper, C.ink); D.text(ctx, n, x + 55, y + 23, { bold: true, align: 'center' }); }
  D.text(ctx, `gate ${f.gateOpen ? 'open' : 'shut'}`, 176, 92, { color: f.gateOpen ? C.mut : C.acc, bold: !f.gateOpen });
  const seen = {};
  for (const e of f.edges) {
    if (e.to === 'Alice') continue;
    const [x1, y1] = pos[e.from], [x2, y2] = pos[e.to], n = (seen[e.from + e.to] = (seen[e.from + e.to] || 0) + 1);
    const ax = x1 + 55 + (x2 > x1 ? 55 : 0), ay = y1 + 18 + (y2 < y1 ? -18 : y2 > y1 ? 18 : 0) + (n - 1) * 8;
    const bx = x2 + 55 - (x2 > x1 ? 55 : 0), by = y2 + 18 + (y2 < y1 ? 18 : y2 > y1 ? -18 : 0) + (n - 1) * 8;
    const leak = e.live && e.from === 'Bob' && e.to === 'secret' && !f.gateOpen;
    ctx.strokeStyle = leak ? C.acc : e.live ? C.ink : C.hair; ctx.lineWidth = leak ? 2.4 : 1.4; ctx.setLineDash(e.live ? [] : [5, 4]);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
    D.text(ctx, `key ${e.h}${e.via.length ? ' via ' + e.via.join(',') : ''}${e.live ? '' : ' (dead)'}`, (ax + bx) / 2 + 6, (ay + by) / 2 - 6, { size: 10, color: leak ? C.acc : e.live ? C.ink : C.mut });
  }
  const px = 470; D.rule(ctx, px - 12, 40, px - 12, h - 40, C.hair);
  D.label(ctx, 'Bob’s results', px, 52);
  const labels = ['read the file', 'read after ping', 'get from Carol'];
  f.res.forEach((v, i) => { D.text(ctx, labels[i], px, 74 + i * 34, { size: 10.5, color: C.mut }); D.text(ctx, v === 0 ? '—' : v < 0 ? `${v} (EBADF)` : `${v} bytes`, px, 90 + i * 34, { mono: true, color: v < 0 || (i === 1 && v > 0) ? C.acc : C.ink }); });
  D.label(ctx, 'running', px, 200); D.text(ctx, f.runner, px, 218, { mono: true });
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  const end = k === F.length - 1;
  D.text(ctx, end ? (f.res[1] > 0 ? 'the caretaker revoked Bob’s key to Carol, but not the key Carol gave him' : 'the membrane revoked every key that passed through it') : 'dashed: a dead key; red: a key that outlives its revocation', 12, h - 16, { color: end && f.res[1] > 0 ? C.acc : C.ink, bold: end });
};
