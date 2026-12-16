// migrate.js — OS-9b (lib/os9b.js) moving a process from alpha to beta, event by event: capture, the manifest, the
// list of missing code, the image, the checks on the target, the rebinding of handles and the resumption. Forge
// the state in transit to see the validator refuse it, or tell a lie it cannot see.
const O = require('book:lib/os9b');
const P = require('book:lib/programs-18');
const D = require('book:lib/draw');
const C = D.C;

exports.meta = {
  title: 'OS-9b: migration with code by hash, state by snapshot',
  chapter: '18',
  about: 'Move wc or tally from alpha to beta: the target receives only the code it lacks, validates the state before running it, and rebinds each handle.',
  size: [640, 440],
  params: {
    program: { value: 'wc', options: ['wc', 'tally'] },
    at: { value: 1000, min: 0, max: 4750, step: 50, label: 'wc: move at step' },
    ticks: { value: 3, min: 0, max: 9, step: 1, label: 'tally: move after this many ticks' },
    engine: { value: 'machine', options: ['machine', 'native'], label: 'engine on alpha' },
    store: { value: 'cold', options: ['cold', 'warm'], label: 'beta already has wc' },
    replica: { value: 'yes', options: ['yes', 'no'], label: 'beta has a copy of the log' },
    ask: { value: 'yes', options: ['yes', 'no'], label: 'ask which code is missing' },
    memory: { value: 'changed', options: ['changed', 'all'] },
    forge: { value: 'none', options: ['none', 'pc', 'stack', 'label', 'locals', 'memory', 'code', 'lines'] },
    step: { value: -1, min: -1, max: 30, step: 1, label: 'event (−1 plays)' },
    rate: { value: 2, min: 1, max: 10, step: 1, label: 'events per second' },
  },
};

// tally between ticks has no frame, so the forgeries of a frame leave its state alone
const top = (s) => s.frames[s.frames.length - 1];
const NEEDS_FRAME = ['pc', 'label', 'locals'];
const FORGE = {
  pc: (s) => { if (top(s)) top(s).pc = 9999; },
  stack: (s) => { s.stack.pop(); },
  // as in §18.6's table: the third open block (block $scanned in wc's _start) moved one instruction
  label: (s) => { const f = top(s); if (!f) return; const l = f.labels[2] || f.labels[f.labels.length - 1]; if (l) l.pc += 1; else f.pc += 1; },
  locals: (s) => { if (top(s)) top(s).locals.push(0); },
  memory: (s) => { s.memory = s.memory.slice(0, 1024); },
  lines: (s) => { if (s.frames.length) s.frames[0].locals[3] = 100; else s.globals[1] = 100; },
};

exports.setup = ({ params: q }) => {
  const w = O.world({ replicas: q.replica === 'yes' ? ['/home/ada/log.txt'] : [], warm: q.store === 'warm' ? [P.wc()] : [] });
  let p;
  try { p = w.alpha.spawn(q.program === 'wc' ? P.wc() : P.tally(), { engine: q.engine }); }
  catch (e) { return { error: `${e.message}: wc stopped inside _start can be captured only on the teaching machine` }; }
  if (q.program === 'wc') w.runTo(p, q.at); else for (let i = 0; i < q.ticks; i++) w.tick(p);
  const store0 = [...w.beta.store.keys()];
  const i0 = w.link.log.length;
  const opts = { ask: q.ask === 'yes', memory: q.memory, engine: 'machine' };
  if (FORGE[q.forge]) opts.forge = FORGE[q.forge];
  if (q.forge === 'code') opts.tamperCode = (sent) => { const d = sent.find((x) => x.bytes.length === 69) || sent[sent.length - 1]; if (d) { d.bytes = d.bytes.slice(); d.bytes[10] ^= 1; } };
  const r = w.migrate(p, 'beta', opts);
  const events = w.log = w.link.log.slice(i0);
  let out = '';
  if (r.ok) { if (q.program === 'wc') w.finish(r.proc); else while (w.tick(r.proc)); out = w.alpha.text() + (w.beta.text() ? ' | beta: ' + w.beta.text() : ''); }
  return { w, r, events, store0, out, frames: r.ok && r.proc.machine ? null : null, snapFrames: p.machine ? p.machine.snapshot().frames.length : 0 };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S, params: q } = env;
  D.clear(ctx, w, h);
  D.text(ctx, `OS-9b · ${q.program} · alpha → beta`, 12, 20, { bold: true, size: 13 });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  if (S.error) { D.stepAt(env, 0, q.rate); D.text(ctx, S.error, 12, 60, { color: C.acc }); return; }
  const E = S.events, k = D.stepAt(env, E.length, q.rate), seen = E.slice(0, k), last = seen[seen.length - 1];
  const r = S.r;
  D.text(ctx, `event ${k} of ${E.length}`, w - 12, 20, { align: 'right', color: C.mut });
  // alpha
  D.box(ctx, 12, 40, 200, 170, C.fill, C.hair); D.text(ctx, 'node alpha', 20, 56, { bold: true });
  const cap = E.find((e) => e.kind === 'capture');
  D.text(ctx, `${q.program} frozen at ${q.program === 'wc' ? 'step ' + cap.step : 'tick ' + q.ticks}`, 20, 76, { size: 10.5 });
  D.text(ctx, `engine: ${q.engine === 'native' ? "the browser's engine" : 'the teaching machine'}`, 20, 92, { size: 10.5, color: C.mut });
  D.text(ctx, `frames in the state: ${S.snapFrames}`, 20, 108, { size: 10.5 });
  D.text(ctx, `state: ${cap.sizes.header} + ${cap.sizes.memory} + ${cap.sizes.registers} bytes`, 20, 124, { size: 10.5 });
  if (q.forge !== 'none') D.text(ctx, `forged in transit: ${q.forge}`, 20, 144, { size: 10.5, color: C.acc, bold: true });
  if (q.program === 'tally' && NEEDS_FRAME.includes(q.forge)) D.text(ctx, 'no frame between ticks: unchanged', 20, 160, { size: 10.5, color: C.mut });
  // beta
  D.box(ctx, 428, 40, 200, 170, C.fill, C.hair); D.text(ctx, 'node beta', 436, 56, { bold: true });
  const imageSeen = seen.some((e) => e.type === 'IMAGE'), store = imageSeen ? [...S.w.beta.store.keys()] : S.store0;
  D.label(ctx, `code store: ${store.length} parts`, 436, 74);
  store.slice(0, 4).forEach((hsh, i) => D.text(ctx, hsh.slice(0, 16) + '…', 436, 90 + i * 13, { mono: true, size: 9.5, color: S.store0.includes(hsh) ? C.mut : C.acc }));
  const val = seen.find((e) => e.kind === 'validate'), ref = seen.find((e) => e.kind === 'refuse'), res = seen.find((e) => e.kind === 'resume');
  const bad = ref || (val && !val.ok ? { error: val.error.replace(/^frame \d+ \([^)]*\): /, '') } : null);
  if (bad) { const ref = bad; D.text(ctx, 'refused:', 436, 152, { color: C.acc, bold: true }); const words = ref.error.split(' '); let line = '', y = 166; for (const wd of words) { if ((line + ' ' + wd).length > 30) { D.text(ctx, line, 436, y, { size: 9.5, color: C.acc }); y += 12; line = wd; } else line = (line + ' ' + wd).trim(); } D.text(ctx, line, 436, y, { size: 9.5, color: C.acc }); }
  else if (val) D.text(ctx, 'validateState: accepted', 436, 152, { color: C.ink, bold: true });
  if (res) { D.text(ctx, `resumed at ${q.program === 'wc' ? 'step ' + res.step : 'a tick boundary'}`, 436, 170, { size: 10.5 }); r.rebound.forEach((x, i) => { if (x && i === 3) D.text(ctx, `handle 3 → ${x.how}`, 436, 186, { size: 10.5, color: x.how === 'local' ? C.acc : C.ink }); }); D.text(ctx, 'console → proxy to alpha', 436, 200, { size: 10.5, color: C.mut }); }
  // the message in flight
  const msg = last && last.kind === 'msg' ? last : null;
  if (msg) {
    const right = msg.from === 'alpha', x0 = right ? 212 : 428, x1 = right ? 428 : 212;
    ctx.strokeStyle = msg.type === 'IMAGE' ? C.acc : C.ink; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x0, 110); ctx.lineTo(x1, 120); ctx.stroke();
    D.text(ctx, `${msg.type}: ${msg.bytes} bytes`, 320, 102, { align: 'center', bold: true, color: msg.type === 'IMAGE' ? C.acc : C.ink });
  }
  // the parts and the totals
  D.rule(ctx, 0, 222, w, 222, C.hair);
  D.label(ctx, 'bytes sent, by part', 12, 240);
  const parts = r.parts, total = Object.values(parts).reduce((a, b) => a + b, 0), scale = 600 / Math.max(1, total);
  let x = 12; const cols = { manifest: C.fill2, want: C.fill2, code: C.mut, state: C.ink, handles: C.hair };
  for (const [name, n] of Object.entries(parts)) { if (!n) continue; ctx.fillStyle = cols[name]; ctx.fillRect(x, 248, Math.max(1, n * scale), 14); x += n * scale; }
  D.text(ctx, Object.entries(parts).map(([n, v]) => `${n} ${v}`).join(' · '), 12, 278, { size: 10, color: C.mut });
  D.text(ctx, `${r.ok ? `${r.bytes} bytes, ${r.messages} messages, ${r.time} µs` : 'refused'}${r.ok ? `; output: ${JSON.stringify(S.out)}` : ''}`, 12, 294, { size: 10, mono: true });
  // the event list
  D.rule(ctx, 0, 304, w, 304, C.hair);
  const desc = (e) => e.kind === 'msg' ? `${e.from} → ${e.to}: ${e.type}, ${e.bytes} bytes` : e.kind === 'capture' ? (q.program === 'wc' ? `alpha: capture at step ${e.step}` : `alpha: capture between tick ${q.ticks} and tick ${q.ticks + 1}`) : e.kind === 'validate' ? `beta: validateState ${e.ok ? 'accepts the state' : 'refuses the state'}` : e.kind === 'refuse' ? `beta: refuses the image: ${e.error.slice(0, 60)}` : e.kind === 'resume' ? `beta: resumes on the ${e.engine === 'machine' ? 'teaching machine' : "browser's engine"}` : e.kind;
  seen.slice(-8).forEach((e, i) => D.text(ctx, desc(e).slice(0, 96), 12, 320 + i * 14, { size: 10, color: e === last ? C.acc : C.ink }));
  if (k === 0) D.text(ctx, 'step forward: capture, manifest, answer, image, checks, resume', 12, 320, { color: C.mut });
};
