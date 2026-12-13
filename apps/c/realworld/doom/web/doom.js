// doom.js — the browser host of CTK-019's playable Doom: ctk-c's module on the browser's own WebAssembly, the WASI host
// of packages/run/src/run/wasi-host.ts (@go-go-golems/ctk-run/wasi, served type-stripped) with the WAD in its in-memory file system, and the `ctk_dg` imports
// (doomgeneric_ctk.c): a canvas, the keyboard, performance.now(). requestAnimationFrame calls doom_tick, which runs Doom's
// loop when a tic is due. URL options: iwad (freedoom1.wad), warp ("1 1" or "1"), skill (1-5), timedemo (demo1: runs
// the demo as fast as it can and shows Doom's result line), args (more arguments, space-separated).
import { jsImports, memFS, wasiHost, WasiExit } from './wasi-host.js';

const q = new URLSearchParams(location.search);
const iwad = q.get('iwad') ?? 'freedoom1.wad';
const timedemo = q.get('timedemo');
const args = ['doom', '-iwad', iwad, '-nogui'];
if (q.get('warp')) args.push('-warp', ...q.get('warp').split(/[ +]/).filter(Boolean));
if (q.get('skill')) args.push('-skill', q.get('skill'));
if (timedemo) args.push('-timedemo', timedemo);
if (q.get('args')) args.push(...q.get('args').split(' ').filter(Boolean));

const canvas = document.getElementById('screen');
const status = document.getElementById('status');
const ctx = canvas.getContext('2d');
let image = null;
// the palette (set_palette): canvas pixels as little-endian words, 0xAABBGGRR
const palette = new Uint32Array(256);

// doomkeys.h
const KEYS = {
  ArrowLeft: 0xac, ArrowRight: 0xae, ArrowUp: 0xad, ArrowDown: 0xaf, Control: 0xa3, ' ': 0xa2, Shift: 0x80 + 0x36,
  Alt: 0x80 + 0x38, Enter: 13, Escape: 27, Tab: 9, Backspace: 0x7f, Pause: 0xff, '-': 0x2d, '=': 0x3d, '+': 0x3d,
  F1: 0x80 + 0x3b, F2: 0x80 + 0x3c, F3: 0x80 + 0x3d, F4: 0x80 + 0x3e, F5: 0x80 + 0x3f, F6: 0x80 + 0x40, F7: 0x80 + 0x41,
  F8: 0x80 + 0x42, F9: 0x80 + 0x43, F10: 0x80 + 0x44, F11: 0x80 + 0x57, F12: 0x80 + 0x58,
};
const doomKey = e => KEYS[e.key] ?? (e.key.length === 1 ? e.key.toLowerCase().charCodeAt(0) & 0x7f : undefined);
const keys = [];
const onKey = pressed => e => {
  const k = doomKey(e);
  if (k === undefined) return;
  e.preventDefault();
  if (pressed && e.repeat) return;
  keys.push((pressed ? 0x100 : 0) | k);
};
window.addEventListener('keydown', onKey(true));
window.addEventListener('keyup', onKey(false));

// what the page shows, and what a test reads (window.doom)
const state = (window.doom = { frames: 0, hash: 0, tics: 0, ticRate: 0, exited: null, output: '', keys });
let stdout = '';
let stderr = '';
const td = new TextDecoder();

const [wasmBytes, wad] = await Promise.all([
  fetch('doom.wasm').then(r => r.arrayBuffer()),
  fetch(iwad).then(r => {
    if (!r.ok) throw new Error(`${iwad}: ${r.status}`);
    return r.arrayBuffer();
  }),
]);
const host = wasiHost({
  args,
  env: [],
  fs: memFS({ [iwad]: new Uint8Array(wad) }),
  write: (fd, b) => {
    const s = td.decode(b);
    if (fd === 1) stdout += s;
    else stderr += s;
    state.output = stdout + stderr;
  },
});
let memory = null;
const u8 = () => new Uint8Array(memory.buffer);
const ctk_dg = {
  init: (w, h) => {
    canvas.width = w;
    canvas.height = h;
    image = ctx.createImageData(w, h);
  },
  set_palette: ptr => {
    const c = new Uint32Array(memory.buffer.slice(ptr >>> 0, (ptr >>> 0) + 1024));
    for (let i = 0; i < 256; i++) {
      const p = c[i]; // XRGB8888
      palette[i] = (0xff000000 | ((p & 255) << 16) | (p & 0xff00) | ((p >>> 16) & 255)) >>> 0;
    }
  },
  draw_frame: (ptr, w, h) => {
    const px = new Uint8Array(memory.buffer, ptr >>> 0, w * h);
    const out = new Uint32Array(image.data.buffer);
    let hash = 0x811c9dc5;
    for (let i = 0; i < w * h; i++) {
      const p = px[i];
      out[i] = palette[p];
      hash = Math.imul(hash ^ p, 16777619) >>> 0;
    }
    ctx.putImageData(image, 0, 0);
    state.frames++;
    state.hash = hash;
  },
  sleep_ms: () => {},
  ticks_ms: () => Math.floor(performance.now()) >>> 0,
  get_key: () => (keys.length ? keys.shift() : -1),
  set_title: (p, n) => {
    document.title = `${td.decode(u8().subarray(p >>> 0, (p >>> 0) + n))} — ctk-c`;
  },
};
const { instance } = await WebAssembly.instantiate(wasmBytes, { wasi_snapshot_preview1: jsImports(host), ctk_dg });
memory = instance.exports.memory;
host.bindBytes(u8);
const x = instance.exports;
/** a little of the game, for tests: doomgeneric_ctk.c's doom_state */
state.game = () => ({ gametic: x.doom_state(0), gamestate: x.doom_state(1), x: x.doom_state(2), y: x.doom_state(3), angle: x.doom_state(4) >>> 0, health: x.doom_state(5), ammo: x.doom_state(6) });

/** run fn; a WASI exit ends the game (state.exited is its code) */
const guard = fn => {
  try {
    fn();
    return true;
  } catch (e) {
    if (!(e instanceof WasiExit)) throw e;
    state.exited = e.code & 255;
    status.textContent = `exited with ${e.code}\n${stderr.trim()}`;
    return false;
  }
};

if (guard(() => x.doom_start())) {
  canvas.focus();
  if (timedemo) {
    // as fast as it can: Doom runs one tic per loop in a timedemo; the page is busy until it ends
    status.textContent = `timedemo ${timedemo}…`;
    setTimeout(() => {
      const t0 = performance.now();
      while (guard(() => x.doom_frame()));
      state.timedemoMs = performance.now() - t0;
      status.textContent = `${stderr.trim()}\n${state.frames} frames in ${state.timedemoMs.toFixed(0)} ms (${((state.frames * 1000) / state.timedemoMs).toFixed(1)} frames/s)`;
    }, 50);
  } else {
    let t0 = performance.now(), tic0 = x.doom_state(0);
    const loop = () => {
      if (!guard(() => x.doom_tick())) return;
      state.tics = x.doom_state(0);
      const now = performance.now();
      if (now - t0 >= 1000) {
        state.ticRate = ((state.tics - tic0) * 1000) / (now - t0);
        t0 = now;
        tic0 = state.tics;
      }
      status.textContent = `tic ${state.tics}, ${state.ticRate.toFixed(1)} tics/s, frame ${state.frames} hash ${state.hash.toString(16).padStart(8, '0')}`;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}
