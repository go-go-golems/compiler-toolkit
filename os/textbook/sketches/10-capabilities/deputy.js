// deputy.js — Hardy's confused deputy on OS-5, one authority check per step. A user asks the compiler server to
// compile prog.f and write the output somewhere. In the ACL world it names the output by path and the compiler opens
// it with its own identity as well as the user's; in the world of keys it passes keys, and the compiler can use only
// those. Watch every check the kernel makes and what happens to the billing file.
const P = require('book:lib/programs-10');
const D = require('book:lib/draw');
const C = D.C;

exports.meta = {
  title: 'The confused deputy',
  chapter: '10',
  about: 'A compiler server writes its output where its client says. With access lists the client can make it overwrite the billing file; with keys it cannot.',
  size: [640, 420],
  params: {
    world: { value: 'acl', options: ['acl', 'cap'] },
    request: { value: 'attack', options: ['honest', 'attack', 'forged'], label: 'request (attack: the bill; forged: a key number the user does not hold)' },
    step: { value: -1, min: -1, max: 12, step: 1, label: 'check (−1 plays)' },
    rate: { value: 1, min: 1, max: 6, step: 1, label: 'checks per second' },
  },
};

exports.setup = ({ params }) => {
  const out = params.world === 'acl' ? (params.request === 'honest' ? '/home/user/prog.o' : '/sysx/bill') : { honest: 2, attack: 3, forged: 7 }[params.request];
  const k = P.bootDeputy(params.world, out), frames = [];
  const snap = (kk) => ({ bill: kk.text('/sysx/bill'), obj: kk.text('/home/user/prog.o') });
  k.onAudit = (a, kk) => { if (a.op !== 'serve' || frames.length) frames.push({ a, files: snap(kk) }); };
  const r = k.run(); frames.push({ a: null, files: snap(k) });
  return { out, frames, result: P.results(k, 'user', 2), r };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S, params } = env, F = S.frames;
  const k = D.stepAt(env, F.length - 1, params.rate), f = F[k];
  D.clear(ctx, w, h);
  D.text(ctx, params.world === 'acl' ? 'access lists: files named by path' : 'keys: files named by handle', 12, 20, { bold: true, size: 13 });
  D.text(ctx, `check ${Math.min(k + 1, F.length - 1)} of ${F.length - 1}`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  D.label(ctx, 'the request', 12, 50);
  D.text(ctx, params.world === 'acl' ? `compile("/home/user/prog.f", "${S.out}")` : `compile(key 1, key ${S.out})`, 12, 68, { mono: true, size: 11 });
  D.label(ctx, 'checks so far', 12, 98);
  F.slice(0, k + 1).filter((x) => x.a).slice(-9).forEach((x, i) => {
    const a = x.a, y = 116 + i * 26, last = x === f;
    D.text(ctx, `${a.proc}: ${a.op} ${a.what}`, 12, y, { size: 10.5, mono: true, color: last ? C.acc : C.ink });
    D.text(ctx, `needs ${a.need}; holds ${a.have}`, 24, y + 12, { size: 9.5, color: C.mut });
    D.text(ctx, a.result === 0 ? 'allowed' : a.result === -13 ? 'EACCES' : 'EBADF', 400, y, { size: 10.5, bold: true, color: a.result ? C.acc : C.ink });
  });
  const px = 470; D.rule(ctx, px - 12, 40, px - 12, h - 40, C.hair);
  D.label(ctx, '/sysx/bill', px, 50);
  f.files.bill.split('\n').filter(Boolean).forEach((l, i) => D.text(ctx, l, px, 68 + i * 15, { mono: true, size: 10.5, color: f.files.bill.startsWith('ada 3') ? C.ink : C.acc }));
  D.label(ctx, '/home/user/prog.o', px, 150);
  D.text(ctx, f.files.obj ? JSON.stringify(f.files.obj).slice(0, 22) : 'empty', px, 168, { mono: true, size: 10.5, color: f.files.obj ? C.ink : C.mut });
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  const done = k === F.length - 1, [call, res] = S.result;
  D.text(ctx, done ? `call returned ${call}; the compiler answered done(${res})` : 'running', 12, h - 16, { bold: true });
  if (done) D.text(ctx, S.frames[F.length - 1].files.bill.startsWith('ada 3') ? 'billing records intact' : 'billing records destroyed', w - 12, h - 16, { align: 'right', bold: true, color: S.frames[F.length - 1].files.bill.startsWith('ada 3') ? C.ink : C.acc });
};
