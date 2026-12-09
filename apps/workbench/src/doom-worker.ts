// doom-worker.ts — Doom's host in the runner worker (CTK-028): the module ctk-c made, with apps/wasm's WASI host and the
// `ctk_dg` imports of doomgeneric_ctk.c, on a thread of its own. The page (runners.ts) shows the frames it posts.
//
// Why a worker: doomgeneric's D_Display melts the screen between game states (a level's start, the menu to the game,
// the attract loop's pages) in a loop of its own that waits for each tic (I_Sleep, I_GetTime) and draws a frame per tic;
// on the page's thread that loop held the page for 1-2 s, during which nothing was shown. Here the loop blocks this
// worker only: each frame is posted as it is drawn, and the page shows it at its next animation frame.
//
// The loop: doom_tick when Doom's next tic is due by its own clock (ticks_ms), then a timer to the tic after. With
// -timedemo, doom_frame as fast as it goes (Doom runs one tic per frame in a timedemo), the frames still posted. A
// frame is converted through the palette into an RGBA buffer the page lends (two in flight); when none is free, the
// frame is not converted and counts as dropped, except inside a run of Doom's loop longer than a tic (a melt), when this
// worker cannot get the page's buffers back and makes new ones. sleep_ms waits for real (a busy wait: a worker has nothing to sleep
// on without SharedArrayBuffer), so the time Doom spends waiting is measured, not hidden in thousands of clock reads.
//
// Messages to the page: { doom: 'init', w, h }, { frame, w, h, hash, n } (frame: the RGBA ArrayBuffer, transferred),
// { stats } (every 500 ms), { timedemo } (at the end of one), and the runner's { out, text } and { exit }.
// From the page: { key } (doomkeys.h code | pressed << 8), { buffer } (an RGBA buffer back), { snapshot } (a profiled
// program's counters, posted as { counters }; they also go before the exit).

import { jsImports, memFS, WasiExit, wasiHost } from '@go-go-golems/ctk-wasm/wasi';
import { counters, profileClock } from './profile-host.ts';
import type { RunStart } from './run-worker.ts';

/** what the page receives every 500 ms of play: totals since the start (the page takes differences) */
export interface DoomStats {
  /** ms since the start of the worker's clock */
  t: number;
  /** doom_tick / doom_frame calls that ran Doom's loop */
  loops: number;
  /** frames Doom drew (draw_frame), and those converted and posted */
  frames: number;
  posted: number;
  /** Doom's gametic */
  tic: number;
  /** ms inside doom_tick/doom_frame: all of it, of which converting frames, and of which waiting in sleep_ms */
  loopMs: number;
  convertMs: number;
  waitMs: number;
  /** the longest single doom_tick, ms (a melt between game states runs inside one) */
  maxLoopMs: number;
  /** a little of the game: doom_state 0-6 */
  game: Record<string, number>;
}

export interface DoomStart extends RunStart {
  mode: 'doom';
  /** run -timedemo as fast as it goes */
  timedemo: boolean;
}

const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
const now = () => performance.now();

export async function runDoom(m: DoomStart, out: (fd: number, s: string) => void): Promise<void> {
  const keys: number[] = [];
  const free: ArrayBuffer[] = [];
  const S: DoomStats = { t: 0, loops: 0, frames: 0, posted: 0, tic: 0, loopMs: 0, convertMs: 0, waitMs: 0, maxLoopMs: 0, game: {} };
  let w = 0;
  let h = 0;
  let hash = 0;
  const palette = new Uint32Array(256);
  let memory: WebAssembly.Memory | null = null;
  let base = -1;
  // when the current run of Doom's loop started; a run longer than a tic is one that does not return (a melt)
  let loopStart = Infinity;
  let blocked = false;
  let lastPost = 0;
  const sendCounters = () => {
    const c = counters(memory ?? undefined, m.profile);
    if (c) post({ counters: c });
  };
  self.onmessage = (e: MessageEvent) => {
    const d = e.data as { key?: number; buffer?: ArrayBuffer; snapshot?: true };
    if (d.snapshot) sendCounters();
    else if (d.key !== undefined) keys.push(d.key);
    else if (d.buffer && d.buffer.byteLength === w * h * 4 && free.length < 3) free.push(d.buffer);
  };
  const dec = new TextDecoder();
  const host = wasiHost({ args: m.args, env: [], fs: memFS(m.files), write: (fd, b) => out(fd, dec.decode(b)) });
  const ctk_dg = {
    init: (width: number, height: number) => {
      w = width;
      h = height;
      free.length = 0;
      free.push(new ArrayBuffer(w * h * 4), new ArrayBuffer(w * h * 4));
      post({ doom: 'init', w, h });
    },
    set_palette: (ptr: number) => {
      const c = new Uint32Array(memory!.buffer.slice(ptr >>> 0, (ptr >>> 0) + 1024));
      for (let i = 0; i < 256; i++) {
        const p = c[i]; // XRGB8888 -> canvas RGBA bytes (little-endian ABGR words)
        palette[i] = (0xff000000 | ((p & 255) << 16) | (p & 0xff00) | ((p >>> 16) & 255)) >>> 0;
      }
    },
    draw_frame: (ptr: number, width: number, height: number) => {
      const t0 = now();
      blocked = !m.timedemo && t0 - loopStart > 1000 / 35;
      const n = width * height;
      const px = new Uint8Array(memory!.buffer, ptr >>> 0, n);
      S.frames++;
      // a buffer the page gave back, else a new one: inside a melt this worker cannot receive the page's messages
      // (Doom's loop does not return), and the melt's frames must still reach the screen; a timedemo never returns
      // to this worker either: its frames go at most 60 a second
      const fresh = blocked || (m.timedemo && t0 - lastPost >= 16);
      const buf = free.pop() ?? (fresh ? new ArrayBuffer(n * 4) : undefined);
      if (buf) {
        // the frame's FNV-1a hash (what tests compare), for the frames shown
        const o = new Uint32Array(buf);
        let x = 0x811c9dc5;
        for (let i = 0; i < n; i++) {
          const p = px[i];
          o[i] = palette[p];
          x = Math.imul(x ^ p, 16777619);
        }
        hash = x >>> 0;
        S.posted++;
        lastPost = t0;
        post({ frame: buf, w: width, h: height, hash, n: S.frames }, [buf]);
      }
      S.convertMs += now() - t0;
    },
    sleep_ms: (ms: number) => {
      const t0 = now();
      const end = t0 + ms;
      while (now() < end);
      S.waitMs += now() - t0;
    },
    ticks_ms: () => {
      const t = Math.floor(now()) >>> 0;
      if (base < 0) base = t;
      return t;
    },
    get_key: () => (keys.length ? keys.shift()! : -1),
    set_title: () => {},
  };
  let x: Record<string, (...a: number[]) => number>;
  try {
    const { instance } = await WebAssembly.instantiate(m.wasm as Uint8Array<ArrayBuffer>, { wasi_snapshot_preview1: jsImports(host), ctk_dg, ctk_profile: { clock: profileClock } } as unknown as WebAssembly.Imports);
    memory = instance.exports.memory as WebAssembly.Memory;
    host.bindBytes(() => new Uint8Array(memory!.buffer));
    x = instance.exports as Record<string, (...a: number[]) => number>;
  } catch (err) {
    out(2, `cannot instantiate: ${(err as Error).message}\n`);
    post({ exit: 1 });
    return;
  }
  const game = () => ({ gametic: x.doom_state(0), gamestate: x.doom_state(1), x: x.doom_state(2), y: x.doom_state(3), angle: x.doom_state(4) >>> 0, health: x.doom_state(5), ammo: x.doom_state(6) });
  const t00 = now();
  const stats = () => {
    S.t = now() - t00;
    S.tic = x.doom_state(0);
    S.game = game();
    post({ stats: { ...S } });
  };
  let done = false;
  /** the exit message (a timedemo's result goes first) */
  let exitMsg: { exit: number } | null = null;
  const guard = (fn: () => unknown): boolean => {
    try {
      fn();
      return true;
    } catch (e) {
      done = true;
      stats();
      if (e instanceof WasiExit) exitMsg = { exit: e.code & 255 };
      else {
        out(2, `wasm trap: ${(e as Error).message}\n`);
        exitMsg = { exit: 134 };
      }
      if (!m.timedemo) {
        sendCounters();
        post(exitMsg);
      }
      return false;
    }
  };
  /** one run of Doom's loop, timed */
  const loop = (f: () => number | void): boolean => {
    const t0 = now();
    loopStart = t0;
    let ran = true;
    const ok = guard(() => (ran = f() !== 0));
    const ms = now() - t0;
    if (ran) {
      S.loops++;
      S.loopMs += ms;
      if (ms > S.maxLoopMs) S.maxLoopMs = ms;
    }
    return ok;
  };
  if (!guard(() => x.doom_start())) {
    if (m.timedemo) {
      sendCounters();
      post(exitMsg);
    }
    return;
  }
  let lastStats = now();
  if (m.timedemo) {
    // as fast as it goes: Doom runs one tic per loop; the run ends with Doom's `timed` line (I_Error: exit 255). The split
    // covers the timed loop only: doom_start ran a first tick, whose screen melt waited in sleep_ms for about a second
    // outside the loop (PR #24's vault report: that wait was subtracted from a loop it was never part of)
    S.frames = 0;
    S.convertMs = 0;
    S.waitMs = 0;
    const t0 = now();
    while (loop(() => x.doom_frame())) {
      if (now() - lastStats >= 500) {
        lastStats = now();
        stats();
      }
    }
    post({ timedemo: { frames: S.frames, ms: now() - t0, loopMs: S.loopMs, convertMs: S.convertMs, waitMs: S.waitMs } });
    sendCounters();
    post(exitMsg);
    return;
  }
  const TIC = 1000 / 35;
  const step = () => {
    if (done) return;
    if (!loop(() => x.doom_tick())) return;
    const t = now();
    if (t - lastStats >= 500) {
      lastStats = t;
      stats();
    }
    // the next tic by Doom's clock (I_GetTime: whole tics since its first ticks_ms), a little after it is due
    const since = Math.floor(t) - base;
    const next = base + (Math.floor(since / TIC) + 1) * TIC + 0.5;
    setTimeout(step, Math.max(0, next - t));
  };
  step();
}
