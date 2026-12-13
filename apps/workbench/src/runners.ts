// runners.ts — how the page runs what ctk-c compiled (the Run view's runners, by the project's run.kind):
//   wasi     a WASI command in the runner worker (run-worker.ts), its output in the terminal
//   exports  a freestanding module's exported functions called in the runner worker
//   sqlite   the SQL console: sqlite_repl.c in the runner worker, one line at a time from the terminal's input
//   doom     Doom in the runner worker (doom-worker.ts: doom_start, then doom_tick when a tic is due, or doom_frame as
//            fast as it goes with -timedemo); the page shows the frames it posts at its animation frames, sends it the
//            keys, and draws a performance overlay (fps, ms per frame: Doom, the palette conversion, putImageData,
//            waiting, idle; frames dropped; the compile settings). CTK-028: on the page's own thread, Doom's screen
//            melt between game states held the page for 1-2 s with nothing shown.

import type { RunContext, Runner, RunSession } from '@go-go-golems/ctk-workbench/page';
import { readProfile } from '@go-go-golems/ctk-mid/profile';
import type { ProfileLayout } from '@go-go-golems/ctk-mid/profile';
import type { RunStart } from './run-worker.ts';
import type { DoomStart, DoomStats } from './doom-worker.ts';

/** the runner worker's code (a Blob URL), made once */
export type RunnerCode = () => Promise<string>;

/** a profiled program's counters, from its worker: read into the Profile view */
function profileFrom(ctx: RunContext): { onCounters(bytes: Uint8Array): void; snapshot(w: Worker | null): void } {
  let snapping = false;
  const t0 = performance.now();
  return {
    onCounters(bytes) {
      const layout = ctx.output.profile as ProfileLayout | undefined;
      if (!layout) return;
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      ctx.setProfile(readProfile(layout, bytes), `${ctx.project.id}, ${snapping ? `a snapshot after ${secs} s` : `the whole run (${secs} s)`}, ${layout.mode}`);
      snapping = false;
    },
    snapshot(w) {
      if (!w || !ctx.output.profile) return;
      snapping = true;
      w.postMessage({ snapshot: true });
    },
  };
}

function workerRun(code: RunnerCode, ctx: RunContext, start: Omit<RunStart, 'wasm'>, onReady?: (w: Worker) => void): RunSession {
  const prof = profileFrom(ctx);
  let resolve!: (c: number | null) => void;
  const done = new Promise<number | null>(r => (resolve = r));
  let worker: Worker | null = null;
  let finished = false;
  const finish = (c: number | null) => {
    if (finished) return;
    finished = true;
    worker?.terminate();
    ctx.term.closePrompt();
    resolve(c);
  };
  void code().then(url => {
    if (finished) return;
    worker = new Worker(url);
    worker.onmessage = (e: MessageEvent) => {
      const m = e.data as { out?: number; text?: string; exit?: number; ready?: boolean; counters?: Uint8Array };
      if (m.counters) prof.onCounters(m.counters);
      else if (m.out !== undefined) ctx.term.write(m.text ?? '', m.out === 2 ? 'err' : 'out');
      else if (m.exit !== undefined) finish(m.exit);
      else if (m.ready) onReady?.(worker!);
    };
    worker.onerror = e => {
      ctx.term.write(`runner: ${e.message}\n`, 'err');
      finish(1);
    };
    const wasm = ctx.output.binary!.slice();
    worker.postMessage({ ...start, wasm, profile: ctx.output.profile as ProfileLayout | undefined } satisfies RunStart, [wasm.buffer]);
  });
  // Stop: a profiled program's counters first (a worker that is busy does not answer: then they are lost)
  const stop = () => {
    if (!ctx.output.profile || !worker) return finish(null);
    prof.snapshot(worker);
    setTimeout(() => finish(null), 300);
  };
  return { stop, done, ...(ctx.output.profile ? { snapshot: () => prof.snapshot(worker) } : {}) };
}

/** the run configuration's files: project files, by the name the program opens them as */
function runFiles(ctx: RunContext): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, path] of Object.entries(ctx.spec.files)) {
    const t = ctx.project.read(path);
    if (t === undefined) ctx.term.write(`run: ${path} is not in the project (for ${name})\n`, 'err');
    else out[name] = t;
  }
  return out;
}

export function runners(code: RunnerCode): Record<string, Runner> {
  return {
    wasi: {
      target: 'wasm',
      title: 'a WASI command in a worker, output here',
      start: ctx => workerRun(code, ctx, { mode: 'command', args: [ctx.project.id, ...ctx.spec.args], stdin: ctx.spec.stdin, files: runFiles(ctx) }),
    },
    exports: {
      target: 'wasm',
      title: 'the exported functions, called with the arguments the run configuration lists',
      start: ctx => workerRun(code, ctx, { mode: 'exports', args: [ctx.project.id], stdin: '', files: {}, calls: ctx.spec.args.length ? splitCalls(ctx.spec.args) : [] }),
    },
    sqlite: {
      target: 'wasm',
      title: 'a SQL console (type SQL below; ; ends a statement)',
      start: ctx => {
        let pending = '';
        return workerRun(code, ctx, { mode: 'repl', args: [ctx.project.id, ...ctx.spec.args], stdin: '', files: runFiles(ctx) }, w => {
          ctx.term.prompt('sqlite> ', line => {
            pending += line + '\n';
            if (/;\s*$/.test(line) || /^\s*\./.test(line)) {
              w.postMessage({ line: pending });
              pending = '';
            }
          });
        });
      },
    },
    doom: { target: 'wasm', title: 'Doom in a canvas (arrows, Ctrl fires, Space opens, Enter, Escape)', start: ctx => startDoom(ctx, code) },
  };
}

/** the run configuration's `exports` arguments: "add 2 3" items (the settings' args are split on spaces: rejoin) */
function splitCalls(args: string[]): string[] {
  const calls: string[] = [];
  for (const a of args) {
    if (/^-?\d+$/.test(a) && calls.length) calls[calls.length - 1] += ` ${a}`;
    else calls.push(a);
  }
  return calls;
}

// doomkeys.h
const KEYS: Record<string, number> = {
  ArrowLeft: 0xac, ArrowRight: 0xae, ArrowUp: 0xad, ArrowDown: 0xaf, Control: 0xa3, ' ': 0xa2, Shift: 0x80 + 0x36,
  Alt: 0x80 + 0x38, Enter: 13, Escape: 27, Tab: 9, Backspace: 0x7f, Pause: 0xff, '-': 0x2d, '=': 0x3d, '+': 0x3d,
  F1: 0x80 + 0x3b, F2: 0x80 + 0x3c, F3: 0x80 + 0x3d, F4: 0x80 + 0x3e, F5: 0x80 + 0x3f, F6: 0x80 + 0x40, F7: 0x80 + 0x41,
  F8: 0x80 + 0x42, F9: 0x80 + 0x43, F10: 0x80 + 0x44, F11: 0x80 + 0x57, F12: 0x80 + 0x58,
};
const doomKey = (e: KeyboardEvent): number | undefined => KEYS[e.key] ?? (e.key.length === 1 ? e.key.toLowerCase().charCodeAt(0) & 0x7f : undefined);

/** what the page shows of a running Doom, and what a test reads (window.doom) */
export interface DoomState {
  /** frames Doom drew; the FNV-1a hash of the last one shown (every frame in play; a timedemo shows 60 a second), its gametic */
  frames: number;
  hash: number;
  tics: number;
  exited: number | null;
  /** a little of the game, as the worker last reported it (doom_state) */
  game?: () => Record<string, number>;
  /** the HUD's numbers over the last second */
  perf?: DoomPerf;
  /** a timedemo's result: frames and ms of Doom's loop */
  timedemoMs?: number;
}

/** the performance HUD's numbers, over the last window (about a second) */
export interface DoomPerf {
  /** frames shown on the canvas per second, frames Doom drew per second, Doom's tics per second (35 is real time) */
  fps: number;
  drawn: number;
  tics: number;
  /** ms per drawn frame: Doom's own work in Wasm, converting the frame through the palette (in the worker), waiting
   * inside Doom's loop (sleep_ms), putImageData on the page; idle: the rest of the frame's time (1000 / drawn) */
  game: number;
  convert: number;
  wait: number;
  put: number;
  idle: number;
  /** frames drawn but not shown (no buffer free in the worker, or replaced before the page's next animation frame) */
  dropped: number;
  /** the page's animation frames per second; the longest single run of Doom's loop (ms) */
  raf: number;
  maxLoop: number;
}

/** -timedemo in the run's arguments */
const isTimedemo = (args: string[]): boolean => args.includes('-timedemo');

async function startDoom(ctx: RunContext, code: RunnerCode): Promise<RunSession> {
  const wads = Object.keys(ctx.spec.external);
  const files: Record<string, Uint8Array | string> = { ...runFiles(ctx) };
  for (const name of wads) {
    ctx.term.write(`loading ${name}…\n`, 'note');
    files[name] = (await ctx.external(name)).slice();
  }
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position: relative; width: 100%; max-width: 960px;';
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  canvas.style.maxWidth = 'none';
  wrap.appendChild(canvas);
  const hud = document.createElement('pre');
  hud.className = 'doomhud';
  hud.style.cssText = 'position: absolute; left: 6px; top: 6px; margin: 0; padding: 4px 6px; font: 11px/1.35 ui-monospace, monospace; color: #e8e8e8; background: rgba(0,0,0,.62); pointer-events: none; white-space: pre;';
  const toggle = document.createElement('button');
  toggle.className = 'btn sm';
  toggle.textContent = 'perf';
  toggle.title = 'the performance overlay (fps, ms per frame)';
  toggle.style.cssText = 'position: absolute; right: 6px; top: 6px; opacity: .75;';
  let showHud = localStorage.getItem('ctk-doom-hud') !== 'off';
  hud.hidden = !showHud;
  toggle.onclick = () => {
    showHud = !showHud;
    hud.hidden = !showHud;
    localStorage.setItem('ctk-doom-hud', showHud ? 'on' : 'off');
    canvas.focus();
  };
  wrap.append(hud, toggle);
  ctx.screen.appendChild(wrap);
  const c2d = canvas.getContext('2d', { alpha: false })!;
  const timedemo = isTimedemo(ctx.spec.args);
  const prof = profileFrom(ctx);
  const state: DoomState = { frames: 0, hash: 0, tics: 0, exited: null };
  (window as unknown as { doom: DoomState }).doom = state;
  let game: Record<string, number> = {};
  state.game = () => game;

  const c = ctx.project.spec.compile;
  const built = `${c.optimize ? 'optimizer on' : '-O0'} · ${c.target} ${(ctx.output.binary!.length / 1024).toFixed(0)} KiB · ${ctx.output.profile ? `profile ${(ctx.output.profile as ProfileLayout).mode}` : 'no profile'}${c.trace.length ? ` · trace ${c.trace.length > 3 ? c.trace.length + ' fns' : c.trace.join(',')}` : ''}`;

  let resolve!: (c: number | null) => void;
  const done = new Promise<number | null>(r => (resolve = r));
  let stopped = false;
  let worker: Worker | null = null;
  // the frame the page shows at its next animation frame, and what it measured
  let pending: { buf: ArrayBuffer; w: number; h: number } | null = null;
  let shown = 0;
  let dropped = 0;
  let putMs = 0;
  let rafs = 0;
  let last: { at: number; s: DoomStats; shown: number; dropped: number; putMs: number; rafs: number } | null = null;
  const giveBack = (buf: ArrayBuffer) => worker?.postMessage({ buffer: buf }, [buf]);
  const onKey = (pressed: boolean) => (e: KeyboardEvent) => {
    const k = doomKey(e);
    if (k === undefined) return;
    e.preventDefault();
    if (pressed && e.repeat) return;
    worker?.postMessage({ key: (pressed ? 0x100 : 0) | k });
  };
  const down = onKey(true);
  const up = onKey(false);
  canvas.addEventListener('keydown', down);
  canvas.addEventListener('keyup', up);
  canvas.addEventListener('click', () => canvas.focus());
  const end = (code: number | null) => {
    if (stopped) return;
    stopped = true;
    state.exited = code;
    worker?.terminate();
    canvas.removeEventListener('keydown', down);
    canvas.removeEventListener('keyup', up);
    resolve(code);
  };
  const paint = () => {
    if (stopped) return;
    rafs++;
    if (pending) {
      const t0 = performance.now();
      c2d.putImageData(new ImageData(new Uint8ClampedArray(pending.buf), pending.w, pending.h), 0, 0);
      putMs += performance.now() - t0;
      shown++;
      giveBack(pending.buf);
      pending = null;
    }
    requestAnimationFrame(paint);
  };
  const report = (s: DoomStats) => {
    const at = performance.now();
    const cur = { at, s, shown, dropped, putMs, rafs };
    if (last && s.t - last.s.t >= 900) {
      const secs = (at - last.at) / 1000;
      const wsecs = (s.t - last.s.t) / 1000;
      const drawn = s.frames - last.s.frames;
      const per = (x: number) => (drawn ? x / drawn : 0);
      const loopMs = s.loopMs - last.s.loopMs;
      const convert = per(s.convertMs - last.s.convertMs);
      const wait = per(s.waitMs - last.s.waitMs);
      const game = per(loopMs) - convert - wait;
      const put = per(putMs - last.putMs);
      const p: DoomPerf = {
        fps: (shown - last.shown) / secs,
        drawn: drawn / wsecs,
        tics: (s.tic - last.s.tic) / wsecs,
        game,
        convert,
        wait,
        put,
        idle: drawn ? Math.max(0, (wsecs * 1000) / drawn - game - convert - wait - put) : 0,
        dropped: dropped - last.dropped + (drawn - (s.posted - last.s.posted)),
        raf: (rafs - last.rafs) / secs,
        maxLoop: s.maxLoopMs,
      };
      state.perf = p;
      const f = (x: number) => x.toFixed(2).padStart(6);
      hud.textContent =
        `fps ${p.fps.toFixed(1)}  drawn ${p.drawn.toFixed(1)}/s  tics ${p.tics.toFixed(1)}/s (35)\n` +
        `ms/frame game ${f(p.game)}  convert ${f(p.convert)}\n` +
        `          put  ${f(p.put)}  wait    ${f(p.wait)}  idle ${f(p.idle)}\n` +
        `dropped ${p.dropped}  raf ${p.raf.toFixed(0)}/s  longest loop ${p.maxLoop.toFixed(0)} ms\n` +
        built;
      last = cur;
    } else if (!last) last = cur;
  };
  const url = await code();
  if (stopped) return { stop: () => end(null), done };
  worker = new Worker(url);
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data as { out?: number; text?: string; exit?: number; doom?: string; w?: number; h?: number; frame?: ArrayBuffer; hash?: number; n?: number; stats?: DoomStats; timedemo?: { frames: number; ms: number; loopMs: number; convertMs: number; waitMs: number }; counters?: Uint8Array };
    if (m.counters) prof.onCounters(m.counters);
    else if (m.frame) {
      if (pending) {
        dropped++;
        giveBack(pending.buf);
      }
      pending = { buf: m.frame, w: m.w!, h: m.h! };
      state.frames = m.n!;
      state.hash = m.hash!;
    } else if (m.stats) {
      game = m.stats.game;
      state.tics = m.stats.tic;
      state.frames = Math.max(state.frames, m.stats.frames);
      report(m.stats);
    } else if (m.doom === 'init') {
      canvas.width = m.w!;
      canvas.height = m.h!;
      canvas.style.aspectRatio = `${m.w} / ${m.h}`;
    } else if (m.timedemo) {
      const t = m.timedemo;
      state.timedemoMs = t.ms;
      const per = (x: number) => (x / t.frames).toFixed(3);
      ctx.term.write(`timedemo: ${t.frames} frames in ${t.ms.toFixed(0)} ms, ${((t.frames * 1000) / t.ms).toFixed(1)} frames/s; ms/frame: Doom ${per(t.loopMs - t.convertMs - t.waitMs)}, convert ${per(t.convertMs)}, wait ${per(t.waitMs)}\n`, 'note');
    } else if (m.out !== undefined) ctx.term.write(m.text ?? '', m.out === 2 ? 'err' : 'out');
    else if (m.exit !== undefined) end(m.exit);
  };
  worker.onerror = e => {
    ctx.term.write(`runner: ${e.message}\n`, 'err');
    end(1);
  };
  const wasm = ctx.output.binary!.slice();
  const start: DoomStart = { mode: 'doom', wasm, args: [ctx.project.id, ...ctx.spec.args], stdin: '', files, timedemo, profile: ctx.output.profile as ProfileLayout | undefined };
  worker.postMessage(start, [wasm.buffer, ...Object.values(files).flatMap(f => (typeof f === 'string' ? [] : [f.buffer as ArrayBuffer]))]);
  canvas.focus();
  ctx.term.write(timedemo ? 'timedemo: Doom runs as fast as it can\n' : 'click the picture for the keyboard; "perf" toggles the overlay\n', 'note');
  requestAnimationFrame(paint);
  const stop = () => {
    if (!ctx.output.profile || !worker) return end(null);
    prof.snapshot(worker);
    setTimeout(() => end(null), 300);
  };
  return { stop, done, ...(ctx.output.profile ? { snapshot: () => prof.snapshot(worker) } : {}) };
}
