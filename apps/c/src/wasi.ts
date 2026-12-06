// wasi.ts — a WASI preview1 host for apps/wasm's interpreter: the functions of `wasi_snapshot_preview1` that ctk-c's C
// library imports (arguments, environment, fd_write, fd_read, proc_exit, clocks), and runWasi, which instantiates a
// command module and calls its `_start`. Node-free: output goes to a callback (or is collected), input comes from a
// byte array, the clock from a callback.

import { Trap, compile as compileWasm, hostFunc, instantiate } from '@go-go-golems/ctk-wasm';
import type { Extern, FuncType, Instance, ValType } from '@go-go-golems/ctk-wasm';

/** WASI errno values (preview1) */
export const ERRNO = { success: 0, badf: 8, inval: 28, nosys: 52, spipe: 70 } as const;

/** thrown by proc_exit; runWasi turns it into the exit code */
export class WasiExit {
  declare code: number;
  constructor(code: number) {
    this.code = code;
  }
}

export interface WasiOptions {
  /** argv, the program's name first */
  args?: string[];
  /** the environment, as NAME=value strings */
  env?: string[];
  /** what reading fd 0 returns, then end of file */
  stdin?: Uint8Array;
  /** where fd 1 and 2 go; when absent, runWasi collects them */
  write?: (fd: number, bytes: Uint8Array) => void;
  /** the time in nanoseconds for clock_time_get (default: Date.now()) */
  now?: (clock: number) => bigint;
}

export interface WasiHost {
  /** the functions, by name, for a resolver of module `wasi_snapshot_preview1` */
  funcs: Record<string, { type: FuncType; f: (a: unknown[]) => unknown[] }>;
  /** connect the host to the instance's memory (after instantiation) */
  bind(inst: Instance): void;
  /** connect the host to a memory given as its bytes, for engines other than the interpreter (rv32emu.ts) */
  bindBytes(bytes: () => Uint8Array): void;
}

const enc = new TextEncoder();

export function wasiHost(opts: WasiOptions): WasiHost {
  let bytes: (() => Uint8Array) | null = null;
  const mem = () => ({ u8: bytes!() });
  const view = () => new DataView(mem().u8.buffer, mem().u8.byteOffset, mem().u8.byteLength);
  const args = (opts.args ?? ['program']).map(a => enc.encode(a + '\0'));
  const env = (opts.env ?? []).map(a => enc.encode(a + '\0'));
  const stdin = opts.stdin ?? new Uint8Array(0);
  let stdinAt = 0;
  const write = opts.write ?? (() => {});
  const t = (params: ValType[], results: ValType[]): FuncType => ({ params, results });
  const n = (x: unknown) => (x as number) >>> 0;
  // the sizes and the contents of a list of strings (argv or environ), as args_sizes_get/args_get want them
  const sizes = (list: Uint8Array[]) => ([pc, pb]: unknown[]) => {
    const v = view();
    v.setUint32(n(pc), list.length, true);
    v.setUint32(n(pb), list.reduce((s, a) => s + a.length, 0), true);
    return [ERRNO.success];
  };
  const contents = (list: Uint8Array[]) => ([pv, pb]: unknown[]) => {
    const v = view();
    let at = n(pb);
    list.forEach((a, i) => {
      v.setUint32(n(pv) + 4 * i, at, true);
      mem().u8.set(a, at);
      at += a.length;
    });
    return [ERRNO.success];
  };
  const funcs: WasiHost['funcs'] = {
    args_sizes_get: { type: t(['i32', 'i32'], ['i32']), f: sizes(args) },
    args_get: { type: t(['i32', 'i32'], ['i32']), f: contents(args) },
    environ_sizes_get: { type: t(['i32', 'i32'], ['i32']), f: sizes(env) },
    environ_get: { type: t(['i32', 'i32'], ['i32']), f: contents(env) },
    fd_write: {
      type: t(['i32', 'i32', 'i32', 'i32'], ['i32']),
      f: ([fd, iovs, len, pn]) => {
        if (n(fd) !== 1 && n(fd) !== 2) return [ERRNO.badf];
        const v = view();
        let total = 0;
        for (let i = 0; i < n(len); i++) {
          const p = v.getUint32(n(iovs) + 8 * i, true);
          const l = v.getUint32(n(iovs) + 8 * i + 4, true);
          if (l) write(n(fd), mem().u8.slice(p, p + l));
          total += l;
        }
        view().setUint32(n(pn), total, true);
        return [ERRNO.success];
      },
    },
    fd_read: {
      type: t(['i32', 'i32', 'i32', 'i32'], ['i32']),
      f: ([fd, iovs, len, pn]) => {
        if (n(fd) !== 0) return [ERRNO.badf];
        const v = view();
        let total = 0;
        for (let i = 0; i < n(len) && stdinAt < stdin.length; i++) {
          const p = v.getUint32(n(iovs) + 8 * i, true);
          const l = Math.min(v.getUint32(n(iovs) + 8 * i + 4, true), stdin.length - stdinAt);
          mem().u8.set(stdin.subarray(stdinAt, stdinAt + l), p);
          stdinAt += l;
          total += l;
        }
        view().setUint32(n(pn), total, true);
        return [ERRNO.success];
      },
    },
    fd_close: { type: t(['i32'], ['i32']), f: ([fd]) => [n(fd) <= 2 ? ERRNO.success : ERRNO.badf] },
    fd_seek: { type: t(['i32', 'i64', 'i32', 'i32'], ['i32']), f: ([fd]) => [n(fd) <= 2 ? ERRNO.spipe : ERRNO.badf] },
    fd_fdstat_get: {
      type: t(['i32', 'i32'], ['i32']),
      f: ([fd, p]) => {
        if (n(fd) > 2) return [ERRNO.badf];
        // filetype character_device (2), no flags, every right
        mem().u8.fill(0, n(p), n(p) + 24);
        const v = view();
        v.setUint8(n(p), 2);
        v.setBigUint64(n(p) + 8, 0xffffffffn, true);
        v.setBigUint64(n(p) + 16, 0xffffffffn, true);
        return [ERRNO.success];
      },
    },
    proc_exit: {
      type: t(['i32'], []),
      f: ([code]) => {
        throw new WasiExit(n(code));
      },
    },
    clock_time_get: {
      type: t(['i32', 'i64', 'i32'], ['i32']),
      f: ([id, , p]) => {
        const ns = opts.now ? opts.now(n(id)) : BigInt(Date.now()) * 1000000n;
        view().setBigUint64(n(p), ns, true);
        return [ERRNO.success];
      },
    },
    random_get: {
      type: t(['i32', 'i32'], ['i32']),
      f: ([p, len]) => {
        // deterministic: tests must not depend on it
        let x = 0x9e3779b9;
        for (let i = 0; i < n(len); i++) {
          x ^= x << 13;
          x ^= x >>> 17;
          x ^= x << 5;
          mem().u8[n(p) + i] = x & 0xff;
        }
        return [ERRNO.success];
      },
    },
    sched_yield: { type: t([], ['i32']), f: () => [ERRNO.success] },
  };
  return { funcs, bind: i => void (bytes = () => i.mem0().u8), bindBytes: b => void (bytes = b) };
}

/** the exit code of a program that trapped (as for SIGABRT), on every engine */
export const TRAP_EXIT = 134;

export interface WasiResult {
  /** the exit code: proc_exit's, 0 when _start returns, TRAP_EXIT on a trap */
  code: number;
  /** the trap's message, when the program trapped (also written to stderr as `wasm trap: MESSAGE`) */
  trap?: string;
  /** what the program wrote to fd 1 and fd 2, as bytes decoded as Latin-1 (one char per byte), when collected */
  stdout: string;
  stderr: string;
}

/** run a WASI command (a module exporting `_start`) on apps/wasm's interpreter */
export function runWasi(bytes: Uint8Array, opts: WasiOptions = {}): WasiResult {
  let stdout = '';
  let stderr = '';
  const latin1 = (b: Uint8Array) => {
    let s = '';
    for (const c of b) s += String.fromCharCode(c);
    return s;
  };
  const host = wasiHost({
    ...opts,
    write:
      opts.write ??
      ((fd, b) => {
        if (fd === 1) stdout += latin1(b);
        else stderr += latin1(b);
      }),
  });
  const c = compileWasm(bytes);
  const inst = instantiate(c, (module: string, name: string): Extern | undefined => {
    const h = module === 'wasi_snapshot_preview1' ? host.funcs[name] : undefined;
    return h ? { kind: 'func', value: hostFunc(h.type, h.f) } : undefined;
  });
  host.bind(inst);
  let code = 0;
  try {
    inst.invoke('_start', []);
  } catch (x) {
    if (x instanceof WasiExit) code = x.code;
    else if (x instanceof Trap) {
      const msg = `wasm trap: ${x.message}\n`;
      if (opts.write) opts.write(2, new TextEncoder().encode(msg));
      else stderr += msg;
      return { code: TRAP_EXIT, trap: x.message, stdout, stderr };
    } else throw x;
  }
  return { code, stdout, stderr };
}
