// dashboard.js — OS-12 serving the chapter's workload of three tenants, against the clock (in steps).
// Top: instances, busy and idle. Middle: one lane per tenant with its starts (tall: a new instance; short: warm),
// requests stopped at their cap (red bars) and rejections (red crosses). Bottom: each tenant's fuel budget.
// The panel on the right counts what has happened so far.
const D = require('book:lib/draw');
const { demo } = require('book:lib/os12');
const C = D.C;

exports.meta = {
  title: 'OS-12: tenant dashboard',
  chapter: '21',
  about: 'Three tenants share OS-12. Change how instances start, how long idle ones are kept, whether they are reset, and whether eve has a budget, and watch starts, rejections and budgets over the run.',
  size: [640, 420],
  params: {
    start: { value: 'snapshot', options: ['cold', 'snapshot'] },
    keepAlive: { value: 20000, min: 0, max: 160000, step: 5000, label: 'keep-alive (steps)' },
    reset: { value: 'on', options: ['on', 'off'] },
    eve: { value: 'limited', options: ['limited', 'unlimited'] },
    step: { value: -1, min: -1, max: 200, step: 1, label: 'frame (−1 plays)' },
    rate: { value: 10, min: 1, max: 40, step: 1, label: 'frames per second' },
  },
};

exports.setup = ({ params }) => {
  const os = demo({ start: params.start, keepAlive: params.keepAlive, reset: params.reset === 'on' });
  if (params.eve === 'unlimited') Object.assign(os.tenants.eve, { rate: 1e9, burst: 1e12, tokens: 1e12, cap: 1e9 });
  const rep = os.run();
  // stopped requests that overlap in time get sub-rows, so that each bar can be seen
  const sub = new Map(), ends = {};
  for (const r of rep.requests.filter((q) => q.status === 'out of fuel').sort((p, q) => p.dispatched - q.dispatched)) {
    const rows = (ends[r.tenant] ||= []); let k = rows.findIndex((e) => e < r.dispatched); if (k < 0) k = rows.length; rows[k] = r.end; sub.set(r.id, k);
  }
  return { rep, sub, end: Math.max(400000, rep.clock), frames: 200 };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S, params } = env, R = S.rep;
  const k = D.stepAt(env, S.frames, params.rate), now = (k / S.frames) * S.end;
  const x0 = 46, W = 400, X = (t) => x0 + (Math.min(t, now) / S.end) * W;
  D.clear(ctx, w, h);
  D.text(ctx, `OS-12 · ${params.start} starts · keep-alive ${params.keepAlive.toLocaleString('en-US')} · reset ${params.reset} · eve ${params.eve}`, 12, 20, { bold: true, size: 12.5 });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // instances over time
  const top = 54, ih = 10, Yi = (n) => top + 60 - n * ih;
  D.label(ctx, 'instances: busy, idle', x0, 46);
  for (const n of [0, 3, 6]) { D.rule(ctx, x0, Yi(n), x0 + W, Yi(n)); D.text(ctx, n, x0 - 6, Yi(n) + 4, { size: 9.5, color: C.mut, align: 'right' }); }
  const lanes = { ada: 150, bob: 178, eve: 206 }, by = 246, bh = 48;
  for (const [t, y] of Object.entries(lanes)) { D.text(ctx, t, 12, y + 4, { bold: true }); D.rule(ctx, x0, y, x0 + W, y, C.hair); }
  D.label(ctx, 'fuel budgets, as a fraction of each ceiling', x0, by - 8);
  // the whole run is drawn faintly first, then the part up to the clock in full colour
  const paint = (lim, ghost) => {
    const X = (t) => x0 + (Math.min(t, lim) / S.end) * W, col = (c) => (ghost ? C.hair : c);
    const ser = R.series.filter((s) => s.t <= lim);
    const area = (key, colour) => {
      ctx.fillStyle = colour; ctx.beginPath(); ctx.moveTo(x0, Yi(0)); let prev = 0;
      for (const s of ser) { const v = key(s); ctx.lineTo(X(s.t), Yi(prev)); ctx.lineTo(X(s.t), Yi(v)); prev = v; }
      ctx.lineTo(X(lim), Yi(prev)); ctx.lineTo(X(lim), Yi(0)); ctx.closePath(); ctx.fill();
    };
    area((s) => s.busy + s.idle, ghost ? C.rule : C.fill2); area((s) => s.busy, ghost ? C.hair : C.ink);
    for (const r of R.requests) {
      const y = lanes[r.tenant], yy = y - 7 - 5 * (S.sub.get(r.id) || 0);
      if (r.status === 'rejected') {
        if (r.at > lim) continue; const x = X(r.at); ctx.lineWidth = 1.4; ctx.strokeStyle = col(C.acc); ctx.beginPath(); ctx.moveTo(x - 3, y - 3); ctx.lineTo(x + 3, y + 3); ctx.moveTo(x - 3, y + 3); ctx.lineTo(x + 3, y - 3); ctx.stroke(); continue;
      }
      if (r.dispatched === undefined || r.dispatched > lim) continue;
      const x = X(r.dispatched);
      if (r.status === 'out of fuel') { ctx.fillStyle = col(C.acc); ctx.fillRect(x, yy, Math.max(1, X(r.end) - x), 3); }
      if (r.start === 'cold' && r.initSteps) { ctx.fillStyle = col(C.acc); ctx.fillRect(x, y + 3, Math.max(1, X(r.dispatched + r.initSteps) - x), 3); }
      ctx.strokeStyle = col(r.start === 'warm' ? C.mut : C.ink); ctx.lineWidth = r.start === 'warm' ? 1 : 1.6;
      ctx.beginPath(); ctx.moveTo(x, y - (r.start === 'warm' ? 4 : 9)); ctx.lineTo(x, y + (r.start === 'warm' ? 4 : 9)); ctx.stroke();
    }
    const tone = { ada: C.ink, bob: C.mut, eve: C.acc };
    for (const t of ['ada', 'bob', 'eve']) {
      const T = R.tenants[t]; if (T.burst > 1e11) continue;
      ctx.strokeStyle = col(tone[t]); ctx.lineWidth = 1.2; ctx.beginPath();
      ser.forEach((s, i) => { const x = X(s.t), y = by + bh - (s.tokens[t] / T.burst) * bh; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.stroke();
    }
  };
  paint(S.end, true); paint(now, false);
  D.rule(ctx, x0, by + bh, x0 + W, by + bh);
  D.text(ctx, 'ada', x0 + W + 4, by + 10, { size: 9.5, color: C.ink }); D.text(ctx, 'bob', x0 + W + 4, by + 22, { size: 9.5, color: C.mut }); D.text(ctx, 'eve', x0 + W + 4, by + 34, { size: 9.5, color: C.acc });
  // the clock
  ctx.fillStyle = C.ink; ctx.fillRect(x0 + (now / S.end) * W - 0.5, 50, 1, by + bh - 50);
  D.text(ctx, `clock ${Math.round(now).toLocaleString('en-US')} steps`, x0, by + bh + 20, { mono: true, size: 10.5 });
  // counts so far
  const cx = 486, done = R.requests.filter((r) => r.end !== undefined && r.end <= now);
  D.label(ctx, 'so far', cx, 46);
  let y = 66;
  for (const t of ['ada', 'bob', 'eve']) {
    const q = done.filter((r) => r.tenant === t), ok = q.filter((r) => r.status === 'ok').length, rej = q.filter((r) => r.status === 'rejected').length, fuel = q.filter((r) => r.status === 'out of fuel').length;
    D.text(ctx, t, cx, y, { bold: true }); D.text(ctx, `${ok} served`, cx + 40, y, { size: 10.5 });
    D.text(ctx, `${rej} rejected${fuel ? `, ${fuel} at cap` : ''}`, cx + 40, y + 14, { size: 10.5, color: rej || fuel ? C.acc : C.mut });
    y += 36;
  }
  const kinds = (k) => done.filter((r) => r.start === k).length;
  D.label(ctx, 'starts', cx, y); y += 16;
  D.text(ctx, `cold ${kinds('cold')}  snapshot ${kinds('snapshot')}  warm ${kinds('warm')}`, cx, y, { size: 10.5 }); y += 24;
  const steps = done.reduce((a, r) => a + r.steps, 0), init = done.reduce((a, r) => a + r.initSteps, 0), bytes = done.reduce((a, r) => a + r.bytes, 0);
  D.label(ctx, 'cost of finished requests', cx, y); y += 16;
  D.text(ctx, `steps ${steps.toLocaleString('en-US')}`, cx, y, { mono: true, size: 10.5 }); y += 14;
  D.text(ctx, `  in init ${init.toLocaleString('en-US')}`, cx, y, { mono: true, size: 10.5, color: init ? C.acc : C.mut }); y += 14;
  D.text(ctx, `bytes copied ${bytes.toLocaleString('en-US')}`, cx, y, { mono: true, size: 10.5 }); y += 24;
  const leaks = done.filter((r) => r.tenant === 'bob' && r.status === 'ok' && r.output !== `hello, ${r.input}\n`);
  D.label(ctx, 'bob’s leaked responses', cx, y); y += 16;
  D.text(ctx, String(leaks.length), cx, y, { bold: true, color: leaks.length ? C.acc : C.ink });
  if (leaks.length) D.text(ctx, JSON.stringify(leaks[leaks.length - 1].output.trim()).slice(0, 26), cx + 24, y, { mono: true, size: 9.5, color: C.acc });
  // footer: the legend
  D.rule(ctx, 0, h - 30, w, h - 30, C.hair);
  D.text(ctx, 'tall tick: new instance · short tick: warm start · red bar below a tick: init · red bar above: stopped at its cap · ×: rejected', 12, h - 12, { size: 9.5, color: C.mut });
};
