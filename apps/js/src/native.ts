// native.ts — compiled functions as native code of this machine: mid through ctk-backend to assembler text, the system C
// compiler to a shared object (apps/wasm's native/build.ts), loaded and called by apps/wasm's spec host over its line
// protocol (`instantiate <id> <path>`, `invoke <id> <hex name> <hex bits>…`, `get <id> <hex name>`). Needs a C compiler;
// x86-64 or AArch64.
//
// One host process serves an instance for as long as it is open, so the module's memory and globals live between calls
// as they do in WebAssembly. The host reads commands from its standard input and answers each with one line; it is
// started with both connected to named pipes, which this process opens with blocking reads and writes, so that a call
// from the interpreter (a synchronous function) can wait for its answer.

import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readSync, rmSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR, MidType, WasmModule } from '@go-go-golems/ctk-mid';
import { buildHost, buildRuntime, compileToSo, hostTarget } from '@go-go-golems/ctk-wasm/native';

/** a native trap: the host's message, and the reason compiled code recorded in its global `abort` (0: none) */
export class NativeTrap extends Error {
  declare abort: number;
  constructor(message: string, abort: number) {
    super(message);
    this.name = 'Trap';
    this.abort = abort;
  }
}

export interface NativeInstance {
  /** call an exported function with machine values (an i32 as a number, an f64 as a double; i64s do not cross): its
   * results, or a NativeTrap */
  invoke(name: string, args: number[], sig: { params: readonly MidType[]; results: readonly MidType[] }): number[];
  /** end the host process */
  close(): void;
}

const hex = (s: string) => `x${Buffer.from(s).toString('hex')}`;
const bitsOf = (x: number): bigint => {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, x, true);
  return dv.getBigUint64(0, true);
};
const doubleOf = (bits: bigint): number => {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setBigUint64(0, BigInt.asUintN(64, bits), true);
  return dv.getFloat64(0, true);
};

/** whether native code cannot run here, and why (false when it can) */
export const NO_NATIVE: string | false =
  process.platform !== 'linux' || !['x64', 'arm64'].includes(process.arch) ? `no native backend for ${process.platform} ${process.arch}` : spawnSync(process.env['CC'] || 'cc', ['--version']).status !== 0 ? 'no C compiler' : false;

/** where the runtime and the host are built: one directory per checkout, since checkouts of different revisions (other
 * worktrees on the same machine) build different runtimes, and one would replace the other's */
export const NATIVE_DIR = join(tmpdir(), `ctk-js-native-${createHash('sha256').update(fileURLToPath(import.meta.url)).digest('hex').slice(0, 12)}`);

/** Build a module as a shared object (the runtime and the host are built in `dir` once) and instantiate it in a host
 * process. */
export function nativeInstance(mod: { module: WasmModule; ir: ModuleOf<MidIR> }, dir: string = NATIVE_DIR): NativeInstance {
  mkdirSync(dir, { recursive: true });
  buildRuntime(dir);
  const host = buildHost(dir);
  const work = mkdtempSync(join(tmpdir(), 'ctk-js-host-'));
  const so = join(work, 'program.so');
  compileToSo({ module: mod.module, ir: mod.ir.clone() }, so, dir, { target: hostTarget() });
  const req = join(work, 'req');
  const resp = join(work, 'resp');
  const made = spawnSync('mkfifo', [req, resp], { encoding: 'utf8' });
  if (made.status !== 0) throw new Error(`mkfifo: ${made.stderr}`);
  // the shell opens the request pipe, then the answer pipe; each open waits until this process opens the other end
  const child = spawn('sh', ['-c', 'exec "$0" < "$1" > "$2"', host, req, resp], { stdio: 'ignore' });
  child.unref();
  const out = openSync(req, 'w');
  const inp = openSync(resp, 'r');
  let pending = '';
  const buf = Buffer.alloc(1 << 16);
  const ask = (line: string): string => {
    writeSync(out, `${line}\n`);
    for (;;) {
      const nl = pending.indexOf('\n');
      if (nl >= 0) {
        const answer = pending.slice(0, nl);
        pending = pending.slice(nl + 1);
        return answer;
      }
      const n = readSync(inp, buf, 0, buf.length, null);
      if (n === 0) throw new Error(`the native host ended (after: ${line})`);
      pending += buf.toString('utf8', 0, n);
    }
  };
  let open = true;
  const instance: NativeInstance = {
    invoke(name, args, sig) {
      const values = args.map((a, k) => (sig.params[k] === 'f64' ? bitsOf(a) : BigInt.asUintN(64, BigInt(a))).toString(16));
      const answer = ask(`invoke 0 ${hex(name)} ${values.join(' ')}`);
      const ok = /^ok((?: [0-9a-f]+)*)$/.exec(answer);
      if (!ok) {
        const reason = /^ok ([0-9a-f]+)$/.exec(ask(`get 0 ${hex('abort')}`));
        throw new NativeTrap(answer.replace(/^trap \d+ /, ''), reason ? Number(BigInt.asIntN(32, BigInt(`0x${reason[1]}`))) : 0);
      }
      return ok[1]
        .trim()
        .split(' ')
        .filter(Boolean)
        .map((h, k) => (sig.results[k] === 'f64' ? doubleOf(BigInt(`0x${h}`)) : Number(BigInt.asIntN(32, BigInt(`0x${h}`)))));
    },
    close() {
      if (!open) return;
      open = false;
      OPEN.delete(instance);
      closeSync(out);
      closeSync(inp);
      rmSync(work, { recursive: true, force: true });
    },
  };
  OPEN.add(instance);
  const loaded = ask(`instantiate 0 ${so}`);
  if (loaded !== 'ok') {
    instance.close();
    throw new Error(`the host did not load the module: ${loaded}`);
  }
  return instance;
}

/** the instances not closed yet: closed when the process exits, so that their hosts end and their files go */
const OPEN = new Set<NativeInstance>();
process.once('exit', () => {
  for (const i of OPEN) i.close();
});
