// Figure 18.2 — the serialized continuation of wc at step 4,700, as OS-9b encodes it and the target decodes it
// (lib/os9b.js encodeState and decodeState): frames as static pointers with their environments.
const S = require('../_svg.js');
const F = require('./_lib.js');
const O = require('book:lib/os9b'), P = require('book:lib/programs-18'), D = require('book:lib/draw');
module.exports = () => {
  const w = O.world(), p = w.alpha.spawn(P.wc()); w.runTo(p, 4700);
  const snap = p.machine.snapshot(), sp = O.splitModule(p.code);
  const hashOf = (fi) => sp.funcs.find((f) => f.index === fi).hash, indexOf = (h) => { const f = sp.funcs.find((x) => x.hash === h); return f && f.index; };
  const st = O.encodeState(snap, sp.mod, hashOf), got = O.decodeState(st.bytes, sp.mod, indexOf);
  const numHead = P.wc().split('\n').find((l) => l.includes('(func $num'));
  const names = { 4: [...numHead.matchAll(/\((?:param|local) (\$\w+) i32\)/g)].map((m) => m[1]), 5: D.funcLines(P.wc()).names };
  const fname = (fi) => (fi === 5 ? '_start' : '$num');
  const lines = { 5: D.funcLines(P.wc()).lines };
  { const src = P.wc(), all = src.split('\n'); const i = all.findIndex((l) => l.includes('(func $num')); const body = []; for (let j = i + 1; j < all.length; j++) { const t = all[j].trim(); if (t.startsWith('(func')) break; body.push(t.replace(/\)+$/, '') || t); } lines[4] = body; }
  let b = '';
  b += S.text(16, 16, `wc at step ${F.fmt(got.counters.steps)}: ${got.frames.length} frames, ${got.stack.length} value${got.stack.length === 1 ? '' : 's'} on the stack, ${st.bytes.length} bytes in all`, 'b');
  const X = 16, FW = 420;
  got.frames.slice().reverse().forEach((fr, k) => {
    const y = 30 + k * 132, callerStop = k > 0;
    b += S.rect(X, y, FW, 120, 'f-fill');
    b += S.text(X + 10, y + 17, `frame ${got.frames.length - 1 - k}: ${fname(fr.func)}${k === 0 ? ' (running)' : ' (waiting for the call to return)'}`, 'b');
    b += S.text(X + 10, y + 35, `static pointer: sha256 ${hashOf(fr.func).slice(0, 16)}…, pc ${fr.pc}`, '', 'start', S.mono + ' font-size="10"');
    const prev = (lines[fr.func] || [])[fr.pc - 1] || '', next = (lines[fr.func] || [])[fr.pc] || '';
    b += S.text(X + 10, y + 51, callerStop ? `stopped after: ${prev}` : `next instruction: ${next}`, callerStop ? 'acc' : 'mut', 'start', S.mono + ' font-size="10"');
    b += S.text(X + 10, y + 71, 'locals', 'lbl mut');
    (names[fr.func] || []).forEach((nm, i) => { b += S.text(X + 60 + i * 72, y + 71, `${nm} ${fr.locals[i]}`, '', 'start', 'font-size="10"'); });
    b += S.text(X + 10, y + 91, 'open blocks', 'lbl mut');
    b += S.text(X + 100, y + 91, fr.labels.length ? fr.labels.map((l) => `pc ${l.pc}, height ${l.height}`).join(';  ') : 'none', '', 'start', 'font-size="10"');
    const end = k === 0 ? got.stack.length : got.frames[got.frames.length - k].base;
    b += S.text(X + 10, y + 109, 'its stack', 'lbl mut');
    b += S.text(X + 100, y + 109, got.stack.slice(fr.base, end).join(', ') || 'empty', '', 'start', 'font-size="10"');
  });
  // the rest of the state
  const rx = 456; b += S.text(rx, 44, 'the rest of the state', 'lbl mut');
  const rows = [['header', st.sizes.header], ['memory runs', st.sizes.memory], ['globals, stack and frames', st.sizes.registers]];
  rows.forEach(([a, n], i) => { b += S.text(rx, 64 + i * 16, a, '', 'start', 'font-size="10"') + S.text(rx + 200, 64 + i * 16, `${n} bytes`, 'mut', 'end', 'font-size="10"'); });
  const base = O.initialMemory(sp.mod); let runs = 0, changed = 0; for (let i = 0; i < got.memory.length;) { if (got.memory[i] === base[i]) { i++; continue; } let j = i; while (j < got.memory.length && got.memory[j] !== base[j]) j++; runs++; changed += j - i; i = j; }
  b += S.text(rx, 124, `${runs} runs of changed memory, ${changed} bytes:`, '', 'start', 'font-size="10"');
  b += S.text(rx, 140, 'the buffer at 256 and the digits below 128', 'mut', 'start', 'font-size="10"');
  b += S.text(rx, 172, 'every frame is a pointer to code', 'mut', 'start', 'font-size="10"');
  b += S.text(rx, 186, 'by content, and data: nothing in it', 'mut', 'start', 'font-size="10"');
  b += S.text(rx, 200, 'points into the sender\'s memory', 'mut', 'start', 'font-size="10"');
  return S.svg(680, 30 + got.frames.length * 132, b);
};
if (require.main === module) process.stdout.write(module.exports());
