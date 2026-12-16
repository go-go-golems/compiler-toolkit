// instance.ts — compiled functions as native code of this machine: mid through ctk-backend to assembler text, the system C
// compiler to a shared object (ctk-run's native/build.ts), loaded and called by the native spec host over its line
// protocol (instantiate, invoke, get and snapshot, see host.c). Needs a C compiler;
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
import { f32, f32bits, f64, f64bits, funcTypes } from '@go-go-golems/ctk-mid';
import type { MidIR, MidType, NumType, WasmModule } from '@go-go-golems/ctk-mid';
import { buildHost, buildRuntime, compileToSo, hostTarget } from './build.ts';
import { PAGE } from '../runtime.ts';
import { readSnapshot } from './snapshot.ts';

/** a native trap: the host's message, and the reason compiled code recorded in its global `abort` (0: none) */
export class NativeTrap extends Error {
  declare abort: number;
  constructor(message: string, abort: number) {
    super(message);
    this.name = 'Trap';
    this.abort = abort;
  }
}

type Scalar<T> = T extends 'i64' ? bigint : T extends NumType ? number : never;
type Packet<T extends readonly MidType[]> = { -readonly [K in keyof T]: Scalar<T[K]> };

export interface NativeInstance {
  /** Call an exported scalar function. i64 words are signed bigints; i32, f32 and f64 use numbers. */
  invoke<const P extends readonly MidType[], const R extends readonly MidType[]>(
    name: string, args: Readonly<Packet<P>>, sig: { params: P; results: R },
  ): Packet<R>;
  /** Copy a byte range of exported memory. The returned view starts at
   * the requested offset and owns its bytes, even after close or growth. */
  snapshot(offset: number, length: number): DataView;
  /** end the host process */
  close(): void;
}

const hex = (s: string) => `x${Buffer.from(s).toString('hex')}`;
const scalar = (t: MidType): t is NumType => t === 'i32' || t === 'i64' || t === 'f32' || t === 'f64';

function encode(type: NumType, value: number | bigint): string {
  if (type === 'i64') {
    if (typeof value !== 'bigint' || BigInt.asIntN(64, value) !== value) throw Error('expected a signed i64 bigint');
    return BigInt.asUintN(64, value).toString(16);
  }
  if (typeof value !== 'number') throw Error('expected a number for ' + type);
  switch (type) {
    case 'i32': return BigInt.asUintN(32, BigInt(value)).toString(16);
    case 'f32': return f32bits(Math.fround(value)).toString(16);
    case 'f64': return f64bits(value).toString(16);
  }
}

function decode(type: NumType, bits: bigint): number | bigint {
  switch (type) {
    case 'i32': return Number(BigInt.asIntN(32, bits));
    case 'i64': return BigInt.asIntN(64, bits);
    case 'f32': return f32(Number(BigInt.asUintN(32, bits)));
    case 'f64': return f64(bits);
  }
}

/** whether native code cannot run here, and why (false when it can) */
export const NO_NATIVE: string | false =
  process.platform !== 'linux' || !['x64', 'arm64'].includes(process.arch) ? `no native backend for ${process.platform} ${process.arch}` : spawnSync(process.env['CC'] || 'cc', ['--version']).status !== 0 ? 'no C compiler' : false;

/** where the runtime and the host are built: one directory per checkout, since checkouts of different revisions (other
 * worktrees on the same machine) build different runtimes, and one would replace the other's */
export const NATIVE_DIR = join(tmpdir(), `ctk-run-native-${createHash('sha256').update(fileURLToPath(import.meta.url)).digest('hex').slice(0, 12)}`);

/** Build a module as a shared object (the runtime and the host are built in `dir` once) and instantiate it in a host
 * process. */
export function nativeInstance(mod: { module: WasmModule; ir: ModuleOf<MidIR> }, dir: string = NATIVE_DIR): NativeInstance {
  const types = funcTypes(mod.module);
  const exports = new Map(mod.module.exports.filter(e => e.kind === 'func').map(e => [e.name, types[e.index]]));
  mkdirSync(dir, { recursive: true });
  buildRuntime(dir);
  const host = buildHost(dir);
  const work = mkdtempSync(join(tmpdir(), 'ctk-run-host-'));
  const so = join(work, 'program.so');
  let out = -1, inp = -1;
  let pending = '';
  const buf = Buffer.alloc(PAGE);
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
      // A page of hex plus "ok " and the newline is the longest valid
      // reply. The client has at most one outstanding request.
      if (pending.length > 2 * PAGE + 4) {
        instance.close();
        throw Error('oversized native host reply');
      }
    }
  };
  let open = true;
  const instance: NativeInstance = {
    invoke(name, args, sig) {
      if (!open) throw Error('native instance is closed');
      const actual = exports.get(name);
      if (!actual) throw Error('no exported function ' + name);
      if (args.length !== actual.params.length || sig.params.length !== actual.params.length)
        throw Error('wrong argument count for ' + name);
      if (sig.results.length !== actual.results.length) throw Error('wrong result count for ' + name);
      const { params, results } = actual;
      if (!params.every(scalar) || !results.every(scalar)) throw Error('expected scalar types for ' + name);
      if (params.some((type, i) => type !== sig.params[i]) || results.some((type, i) => type !== sig.results[i]))
        throw Error('wrong native signature for ' + name);
      // host.c reads %4095s, accepts scalar arguments while k < 510 and returns into slots[512].
      const field = hex(name);
      if (field.length > 4095 || args.length > 510 || sig.results.length > 512)
        throw Error('native host capacity exceeded for ' + name);
      const values = args.map((a, k) => encode(params[k], a));
      const answer = ask(`invoke 0 ${field} ${values.join(' ')}`);
      const ok = /^ok((?: [0-9a-f]+)*)$/.exec(answer);
      if (!ok) {
        const reason = /^ok ([0-9a-f]+)$/.exec(ask(`get 0 ${hex('abort')}`));
        throw new NativeTrap(answer.replace(/^trap \d+ /, ''), reason ? Number(BigInt.asIntN(32, BigInt(`0x${reason[1]}`))) : 0);
      }
      const words = ok[1] ? ok[1].slice(1).split(' ') : [];
      if (words.length !== sig.results.length) throw Error('wrong native reply length for ' + name);
      return words.map((word, i) => decode(results[i], BigInt('0x' + word))) as Packet<typeof sig.results>;
    },
    snapshot(offset, length) {
      if (!open) throw Error('native instance is closed');
      return readSnapshot(ask, offset, length);
    },
    close() {
      if (!open) return;
      open = false;
      OPEN.delete(instance);
      if (out >= 0) closeSync(out);
      if (inp >= 0) closeSync(inp);
      rmSync(work, { recursive: true, force: true });
    },
  };
  try {
    compileToSo({ module: mod.module, ir: mod.ir.clone() }, so, dir, { target: hostTarget() });
    const req = join(work, 'req');
    const resp = join(work, 'resp');
    const made = spawnSync('mkfifo', [req, resp], { encoding: 'utf8' });
    if (made.status !== 0) throw new Error(`mkfifo: ${made.stderr}`);
    // Both opens block until the shell opens the same pipes in the same order.
    spawn('sh', ['-c', 'exec "$0" < "$1" > "$2"', host, req, resp], { stdio: 'ignore' }).unref();
    out = openSync(req, 'w');
    inp = openSync(resp, 'r');
    const loaded = ask(`instantiate 0 ${so}`);
    if (loaded !== 'ok') throw new Error(`the host did not load the module: ${loaded}`);
    OPEN.add(instance);
    return instance;
  } catch (error) {
    instance.close();
    throw error;
  }
}

/** the instances not closed yet: closed when the process exits, so that their hosts end and their files go */
const OPEN = new Set<NativeInstance>();
process.once('exit', () => {
  for (const i of OPEN) i.close();
});
