// run-worker.ts — the program runner's worker: a Wasm module ctk-c made, on the browser's own WebAssembly, with apps/wasm's
// WASI host (@go-go-golems/ctk-wasm/wasi: argv, stdin, an in-memory file system), its output streamed to the page. A worker
// of its own, so a long program never holds the page and Stop is terminate(). Modes:
//   command   _start (a WASI command), then { exit }
//   exports   call exported functions: each call is "name arg…" with integer arguments, its result printed
//   repl      the SQL console (sqlite_repl.c): repl_open, then each { line } through repl_buffer and repl_exec
//   doom      Doom (doom-worker.ts): its frames posted to the page, its keys from the page
// Messages to the page: { out: fd, text }, { exit: code }, { ready: true } (repl: waiting for lines), and for a program
// compiled with profiling (`profile`, mid's layout: its clock is ctk_profile.clock) { counters } — the bytes of its
// counters — before its exit and when the page asks ({ snapshot }).


import { jsImports, memFS, WasiExit, wasiHost } from '@go-go-golems/ctk-wasm/wasi';
import { runDoom } from './doom-worker.ts';
import { counters, profileClock } from './profile-host.ts';
import type { DoomStart } from './doom-worker.ts';

export interface RunStart {
  wasm: Uint8Array;
  mode: 'command' | 'exports' | 'repl' | 'doom';
  args: string[];
  stdin: string;
  files: Record<string, string | Uint8Array>;
  /** exports mode: the calls */
  calls?: string[];
  /** the program's profile layout (compiled with profiling): where its counters are */
  profile?: { base: number; bytes: number };
}


const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
const enc = new TextEncoder();
const dec = new TextDecoder();
const out = (fd: number, s: string) => post({ out: fd, text: s });

let instance: WebAssembly.Instance | null = null;
let layout: RunStart['profile'];
const sendCounters = () => {
  const c = counters(instance?.exports.memory as WebAssembly.Memory | undefined, layout);
  if (c) post({ counters: c });
};
/** the program ended: its counters, then its exit */
const exit = (code: number) => {
  sendCounters();
  post({ exit: code });
};

/** run fn; a WASI exit or a trap ends the program */
function guard(fn: () => void): boolean {
  try {
    fn();
    return true;
  } catch (e) {
    if (e instanceof WasiExit) exit(e.code & 255);
    else {
      out(2, `wasm trap: ${(e as Error).message}\n`);
      exit(134);
    }
    return false;
  }
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data as RunStart | { line: string } | { snapshot: true };
  if ('snapshot' in m) return sendCounters();
  if (!('line' in m) && m.mode === 'doom') return runDoom(m as DoomStart, out);
  if ('line' in m) {
    if (!instance) return;
    const x = instance.exports as Record<string, (...a: number[]) => number>;
    const bytes = enc.encode(m.line);
    guard(() => {
      const p = x.repl_buffer(bytes.length);
      new Uint8Array((instance!.exports.memory as WebAssembly.Memory).buffer, p, bytes.length).set(bytes);
      x.repl_exec(bytes.length);
      post({ ready: true });
    });
    return;
  }
  const host = wasiHost({
    args: m.args,
    env: [],
    stdin: enc.encode(m.stdin),
    fs: memFS(m.files),
    write: (fd, b) => out(fd, dec.decode(b, { stream: false })),
  });
  try {
    const mod = await WebAssembly.compile(m.wasm as Uint8Array<ArrayBuffer>);
    // a freestanding module's undefined functions are imports from `env`: they trap if called
    const env: Record<string, () => never> = {};
    for (const i of WebAssembly.Module.imports(mod))
      if (i.module === 'env' && i.kind === 'function')
        env[i.name] = () => {
          throw new Error(`${i.name} is not defined (an import from env)`);
        };
    layout = m.profile;
    instance = await WebAssembly.instantiate(mod, { wasi_snapshot_preview1: jsImports(host), env, ctk_profile: { clock: profileClock } });
  } catch (err) {
    out(2, `cannot instantiate: ${(err as Error).message}\n`);
    post({ exit: 1 });
    return;
  }
  const mem = instance.exports.memory as WebAssembly.Memory | undefined;
  host.bindBytes(() => new Uint8Array(mem ? mem.buffer : new ArrayBuffer(0)));
  const x = instance.exports as Record<string, (...a: unknown[]) => unknown>;
  if (m.mode === 'command') {
    if (typeof x._start !== 'function') {
      out(2, 'the module has no _start (a freestanding program: run its exports)\n');
      post({ exit: 1 });
      return;
    }
    if (guard(() => x._start())) exit(0);
  } else if (m.mode === 'exports') {
    for (const call of m.calls ?? []) {
      const [name, ...args] = call.split(/\s+/);
      const f = x[name];
      if (typeof f !== 'function') {
        out(2, `${name}: not exported (exports: ${Object.keys(x).filter(k => typeof x[k] === 'function').join(', ')})\n`);
        continue;
      }
      if (!guard(() => out(1, `${name}(${args.join(', ')}) = ${String(f(...args.map(a => (/^-?\d+$/.test(a) ? Number(a) : a))))}\n`))) return;
    }
    exit(0);
  } else {
    if (typeof x.repl_open !== 'function') {
      out(2, 'the module has no repl_open (sqlite_repl.c)\n');
      post({ exit: 1 });
      return;
    }
    if (guard(() => x.repl_open())) post({ ready: true });
  }
};
