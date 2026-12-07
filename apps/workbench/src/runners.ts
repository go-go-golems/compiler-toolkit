// runners.ts — how the page runs what ctk-c compiled (the Run view's runners, by the project's run.kind):
//   wasi     a WASI command in the runner worker (run-worker.ts), its output in the terminal
//   exports  a freestanding module's exported functions called in the runner worker
//   sqlite   the SQL console: sqlite_repl.c in the runner worker, one line at a time from the terminal's input
//   doom     Doom on the page's own thread, in a canvas (apps/c/realworld/doom/web/doom.js's host): doom_start, then
//            doom_tick from requestAnimationFrame; the ctk_dg imports draw, read the keyboard and the clock

import { jsImports, memFS, WasiExit, wasiHost } from '@go-go-golems/ctk-c/wasi-host';
import type { RunContext, Runner, RunSession } from '@go-go-golems/ctk-workbench/page';
import type { RunStart } from './run-worker.ts';

/** the runner worker's code (a Blob URL), made once */
export type RunnerCode = () => Promise<string>;

function workerRun(code: RunnerCode, ctx: RunContext, start: Omit<RunStart, 'wasm'>, onReady?: (w: Worker) => void): RunSession {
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
      const m = e.data as { out?: number; text?: string; exit?: number; ready?: boolean };
      if (m.out !== undefined) ctx.term.write(m.text ?? '', m.out === 2 ? 'err' : 'out');
      else if (m.exit !== undefined) finish(m.exit);
      else if (m.ready) onReady?.(worker!);
    };
    worker.onerror = e => {
      ctx.term.write(`runner: ${e.message}\n`, 'err');
      finish(1);
    };
    const wasm = ctx.wasm.slice();
    worker.postMessage({ ...start, wasm } satisfies RunStart, [wasm.buffer]);
  });
  return { stop: () => finish(null), done };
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
      title: 'a WASI command in a worker, output here',
      start: ctx => workerRun(code, ctx, { mode: 'command', args: [ctx.project.id, ...ctx.spec.args], stdin: ctx.spec.stdin, files: runFiles(ctx) }),
    },
    exports: {
      title: 'the exported functions, called with the arguments the run configuration lists',
      start: ctx => workerRun(code, ctx, { mode: 'exports', args: [ctx.project.id], stdin: '', files: {}, calls: ctx.spec.args.length ? splitCalls(ctx.spec.args) : [] }),
    },
    sqlite: {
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
    doom: { title: 'Doom in a canvas (arrows, Ctrl fires, Space opens, Enter, Escape)', start: startDoom },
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
  frames: number;
  hash: number;
  tics: number;
  exited: number | null;
  game?: () => Record<string, number>;
}

async function startDoom(ctx: RunContext): Promise<RunSession> {
  const wads = Object.keys(ctx.spec.external);
  const files: Record<string, Uint8Array | string> = { ...runFiles(ctx) };
  for (const name of wads) {
    ctx.term.write(`loading ${name}…\n`, 'note');
    files[name] = await ctx.external(name);
  }
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  ctx.screen.appendChild(canvas);
  const c2d = canvas.getContext('2d')!;
  let image: ImageData | null = null;
  const palette = new Uint32Array(256);
  const keys: number[] = [];
  const state: DoomState = { frames: 0, hash: 0, tics: 0, exited: null };
  (window as unknown as { doom: DoomState }).doom = state;
  const onKey = (pressed: boolean) => (e: KeyboardEvent) => {
    const k = doomKey(e);
    if (k === undefined) return;
    e.preventDefault();
    if (pressed && e.repeat) return;
    keys.push((pressed ? 0x100 : 0) | k);
  };
  const down = onKey(true);
  const up = onKey(false);
  canvas.addEventListener('keydown', down);
  canvas.addEventListener('keyup', up);
  const td = new TextDecoder();
  const host = wasiHost({
    args: [ctx.project.id, ...ctx.spec.args],
    env: [],
    fs: memFS(files),
    write: (fd, b) => ctx.term.write(td.decode(b), fd === 2 ? 'err' : 'out'),
  });
  let memory: WebAssembly.Memory | null = null;
  const u8 = () => new Uint8Array(memory!.buffer);
  const ctk_dg = {
    init: (w: number, h: number) => {
      canvas.width = w;
      canvas.height = h;
      image = c2d.createImageData(w, h);
    },
    set_palette: (ptr: number) => {
      const c = new Uint32Array(memory!.buffer.slice(ptr >>> 0, (ptr >>> 0) + 1024));
      for (let i = 0; i < 256; i++) {
        const p = c[i]; // XRGB8888
        palette[i] = (0xff000000 | ((p & 255) << 16) | (p & 0xff00) | ((p >>> 16) & 255)) >>> 0;
      }
    },
    draw_frame: (ptr: number, w: number, h: number) => {
      const px = new Uint8Array(memory!.buffer, ptr >>> 0, w * h);
      const out = new Uint32Array(image!.data.buffer);
      let hash = 0x811c9dc5;
      for (let i = 0; i < w * h; i++) {
        const p = px[i];
        out[i] = palette[p];
        hash = Math.imul(hash ^ p, 16777619) >>> 0;
      }
      c2d.putImageData(image!, 0, 0);
      state.frames++;
      state.hash = hash;
    },
    sleep_ms: () => {},
    ticks_ms: () => Math.floor(performance.now()) >>> 0,
    get_key: () => (keys.length ? keys.shift()! : -1),
    set_title: () => {},
  };
  const { instance } = await WebAssembly.instantiate(ctx.wasm as Uint8Array<ArrayBuffer>, { wasi_snapshot_preview1: jsImports(host), ctk_dg } as unknown as WebAssembly.Imports);
  memory = instance.exports.memory as WebAssembly.Memory;
  host.bindBytes(u8);
  const x = instance.exports as Record<string, (...a: number[]) => number>;
  state.game = () => ({ gametic: x.doom_state(0), gamestate: x.doom_state(1), x: x.doom_state(2), y: x.doom_state(3), health: x.doom_state(5) });
  let resolve!: (c: number | null) => void;
  const done = new Promise<number | null>(r => (resolve = r));
  let stopped = false;
  const end = (c: number | null) => {
    if (stopped) return;
    stopped = true;
    state.exited = c;
    canvas.removeEventListener('keydown', down);
    canvas.removeEventListener('keyup', up);
    resolve(c);
  };
  const guard = (fn: () => void): boolean => {
    try {
      fn();
      return true;
    } catch (e) {
      if (e instanceof WasiExit) end(e.code & 255);
      else {
        ctx.term.write(`wasm trap: ${(e as Error).message}\n`, 'err');
        end(134);
      }
      return false;
    }
  };
  if (guard(() => x.doom_start())) {
    canvas.focus();
    ctx.term.write('click the picture for the keyboard\n', 'note');
    canvas.addEventListener('click', () => canvas.focus());
    const loop = () => {
      if (stopped) return;
      if (!guard(() => x.doom_tick())) return;
      state.tics = x.doom_state(0);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  return { stop: () => end(null), done };
}
