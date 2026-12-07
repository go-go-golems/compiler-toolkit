// wasi.ts — WASI commands on the board (CTK-008 C3): a command module compiled by the RV32 backend, run by the
// firmware's runtime (wasmrt.c) with the WASI functions of its `w wasi` instance (fd_write to the console, fd_read from
// bytes sent before the run, proc_exit, args, an empty environ, clock_time_get). The caller compiles; this file only
// speaks the protocol, so it needs no compiler (p4/tsconfig.json does not type-check apps/wasm's sources).
//
// The sequence: `w reset`; `w wasi xHEX...` (the arguments, the program's name first) → "#WASI id"; `w wasi-in HEX`
// for stdin; the image uploaded; `w inst` with every wasi_snapshot_preview1 import resolved to `id:k` (k its index in
// WASI_FUNCS, the order of wasmrt.c's table); `w call INST _start` → "#O FD TEXT" lines for the output, then "#R"
// (returned), "#EXIT CODE" (proc_exit) or "#TRAP CODE INDEX".

import type { Port } from './serial.ts';
import { uploadImage, wInst } from './wasmrt.ts';

/** the WASI functions of the firmware's `w wasi` instance, in its export order (wasmrt.c WASI_FUNCS) */
export const WASI_FUNCS = [
  'fd_write', 'fd_read', 'proc_exit', 'args_sizes_get', 'args_get', 'environ_sizes_get', 'environ_get', 'clock_time_get',
  // CTK-019: the file calls, on the directory of `w wasi-root` (none unless it is given)
  'fd_prestat_get', 'fd_prestat_dir_name', 'path_open', 'fd_close', 'fd_seek', 'path_unlink_file', 'path_create_directory',
  'path_remove_directory', 'path_rename',
  // CTK-018: what wasi-libc's stdio (isatty) and fcntl call besides
  'fd_fdstat_get', 'fd_fdstat_set_flags',
];

/** the runtime's trap messages (apps/wasm/src/backend/rv32/emu.ts TRAP_MESSAGES), by code */
export const TRAP_MESSAGES: Record<number, string> = {
  1: 'unreachable', 2: 'integer divide by zero', 3: 'integer overflow', 4: 'invalid conversion to integer',
  5: 'out of bounds memory access', 6: 'undefined element', 7: 'uninitialized element', 8: 'indirect call type mismatch',
  9: 'call stack exhausted', 10: 'out of bounds table access',
};

export interface BoardImport {
  module: string;
  name: string;
  kind: string;
}

export interface BoardWasiResult {
  /** the exit code: proc_exit's, 0 when _start returns, 134 on a trap (as every other engine of ctk-c) */
  code: number;
  trap?: string;
  /** fd 1 and fd 2, bytes as Latin-1 characters */
  stdout: string;
  stderr: string;
  /** milliseconds: the upload, and the whole `w call` (the run plus the console output at 115200 baud) */
  uploadMs: number;
  runMs: number;
  instantiateUs: number;
}

const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');

function unescape(s: string): string {
  return s.replace(/\\x([0-9a-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

/** run a WASI command image on the board: args are argv (the program's name first) */
export function runWasiOnBoard(p: Port, image: Uint8Array, imports: readonly BoardImport[], args: readonly string[], opts: { stdin?: Uint8Array; timeoutMs?: number } = {}): BoardWasiResult {
  p.command('w reset', 10_000);
  const w = p.command(`w wasi ${args.map((a) => `x${hex(Buffer.from(a, 'latin1'))}`).join(' ')}`, 10_000);
  const m = w.map((l) => /^#WASI (\d+)$/.exec(l)).find(Boolean);
  if (!m) throw new Error(`board: w wasi: ${w.join(' | ')}`);
  const wasiId = Number(m[1]);
  const stdin = opts.stdin ?? new Uint8Array(0);
  for (let off = 0; off < stdin.length; off += 1500) {
    const e = p.command(`w wasi-in ${hex(stdin.subarray(off, off + 1500))}`, 10_000).find((l) => l.startsWith('#ERR'));
    if (e) throw new Error(`board: ${e}`);
  }
  const t0 = Date.now();
  uploadImage(p, image);
  const uploadMs = Date.now() - t0;
  const refs = imports.map((im) => {
    const k = im.module === 'wasi_snapshot_preview1' && im.kind === 'func' ? WASI_FUNCS.indexOf(im.name) : -1;
    return k < 0 ? '-' : `${wasiId}:${k}`;
  });
  const inst = wInst(p, refs);
  if (inst.kind !== 'ok') throw new Error(`board: instantiation: ${JSON.stringify(inst)}`);
  const t1 = Date.now();
  const lines = p.command(`w call ${inst.id} _start`, opts.timeoutMs ?? 600_000);
  const runMs = Date.now() - t1;
  let stdout = '';
  let stderr = '';
  let code: number | null = null;
  let trap: string | undefined;
  for (const l of lines) {
    const o = /^#O ([12]) (.*)$/.exec(l);
    if (o) {
      if (o[1] === '1') stdout += unescape(o[2]!);
      else stderr += unescape(o[2]!);
      continue;
    }
    const x = /^#EXIT (\d+)$/.exec(l);
    if (x) code = Number(x[1]);
    else if (l === '#R' || l.startsWith('#R ')) code = 0;
    else {
      const t = /^#TRAP (\d+) (\d+)$/.exec(l);
      if (t) {
        const c = Number(t[1]);
        trap = `${TRAP_MESSAGES[c] ?? `trap ${c}`}${c === 6 || c === 7 ? ` ${t[2]}` : ''}`;
        stderr += `wasm trap: ${trap}\n`;
        code = 134;
      } else if (l.startsWith('#ERR')) throw new Error(`board: ${l}`);
    }
  }
  if (code === null) throw new Error(`board: no result from w call: ${lines.slice(-5).join(' | ')}`);
  return { code, trap, stdout, stderr, uploadMs, runMs, instantiateUs: inst.us };
}
