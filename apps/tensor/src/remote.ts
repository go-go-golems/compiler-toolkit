// remote.ts — compile and run a CUDA unit on a GPU machine over ssh, and check it against the f32 meaning. A port of
// the workbench's tools/cuda-remote.mjs and src/tensor/cuda-runtime.ts, as async functions (so a test file runs its
// programs concurrently from one process):
//   - the unit and its request (inputs.bin, "TIXCUDA1") are uploaded with tar to their own remote directory,
//     ~/irwb-cuda/ctk-tensor/run/<uuid>, which the fetch of out/ removes;
//   - nvcc -O3 -arch=sm_121 compiles into a cache, ~/irwb-cuda/ctk-tensor/build/<hash of compiler, flags, source>,
//     under a lock per entry, so a unit run in several modes is compiled once;
//   - a timed run (`timed`) holds the GPU's exclusive lock, flock ~/irwb-cuda/.gpu.lock, the one the workbench's
//     timed users take; untimed runs do not wait for it;
//   - a connection that sshd dropped (it allows ten unauthenticated connections at a time) is retried in a fresh
//     remote directory; a failed compile or run is not.
// The host is CUDA_REMOTE_HOST (e.g. manuel@bling.local); the compiler CUDA_REMOTE_NVCC (default
// /usr/local/cuda-13.0/bin/nvcc). Nothing is installed on the machine and no process is left running.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plain, value } from './affine.ts';
import { compareCuda, cudaCases, modesOf, type Mode, type Tensors } from './check.ts';
import type { CudaKernel, CudaProgram } from './cuda.ts';
import { size } from './evaluate.ts';
import { metaOf, type TixFn } from './ir.ts';

export interface RemoteOptions {
  /** user@host; default CUDA_REMOTE_HOST */
  host?: string;
  arch?: string;
}
const remoteRoot = 'irwb-cuda/ctk-tensor';
export function remoteHost(options: RemoteOptions = {}): string {
  const host = options.host ?? process.env.CUDA_REMOTE_HOST;
  if (!host) throw Error('No GPU host: set CUDA_REMOTE_HOST (e.g. manuel@bling.local)');
  return host;
}
const nvcc = () => process.env.CUDA_REMOTE_NVCC ?? '/usr/local/cuda-13.0/bin/nvcc';
const q = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";

interface Exit {
  status: number | null;
  stdout: Buffer;
  stderr: string;
  error?: Error;
}
function run(command: string, args: string[], input?: Buffer | string): Promise<Exit> {
  return new Promise(resolve => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [],
      err: Buffer[] = [];
    let error: Error | undefined;
    child.stdout.on('data', d => out.push(d));
    child.stderr.on('data', d => err.push(d));
    child.on('error', e => (error = e));
    child.stdin.on('error', () => {});
    child.on('close', status =>
      resolve({ status, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString(), ...(error && { error }) }),
    );
    child.stdin.end(input ?? '');
  });
}

// A connection sshd dropped, as opposed to a command that failed: the remote work never started, so it can be
// repeated. ssh says so on stderr and exits 255.
const dropped =
  /kex_exchange_identification|ssh_exchange_identification|Connection closed|Connection reset|Connection timed out|Connection refused|No route to host|Network is unreachable|Broken pipe|closed by remote host|client_loop|Timeout, server|Control socket/;
class Dropped extends Error {}
async function ssh(host: string, what: string, command: string, input?: Buffer | string): Promise<Exit> {
  const r = await run('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '--', host, command], input);
  if (r.status === 0) return r;
  const said = [r.error?.message, r.stderr, r.stdout.toString()].filter(Boolean).join('\n').trim();
  const message = `${what}: ${said || 'exit ' + r.status}`;
  throw dropped.test(said) || (r.status === 255 && !said) ? new Dropped(message) : new Error(message);
}
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));
async function retried<T>(job: () => Promise<T>, attempts = 6): Promise<T> {
  for (let attempt = 1; ; ++attempt) {
    try {
      return await job();
    } catch (error) {
      if (!(error instanceof Dropped) || attempt === attempts) throw error;
      await sleep(Math.round(Math.min(4000, 250 * 2 ** (attempt - 1)) * (0.75 + Math.random() / 2)));
    }
  }
}
// At most four jobs at a time from this process: sshd drops connections past ten.
let running = 0;
const waiting: (() => void)[] = [];
async function limited<T>(job: () => Promise<T>): Promise<T> {
  if (running >= 4) await new Promise<void>(r => waiting.push(r));
  running++;
  try {
    return await job();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/** The GPU machine: its GPUs, driver and compiler (one ssh call). */
export async function describeGpu(options: RemoteOptions = {}) {
  const host = remoteHost(options);
  const said = (
    await retried(() =>
      ssh(host, 'ssh describe', `nvidia-smi --query-gpu=name,driver_version --format=csv,noheader && echo @@nvcc && ${q(nvcc())} --version`),
    )
  ).stdout.toString();
  const [gpus, version = ''] = said.split('@@nvcc\n');
  const release = /release ([^,\n]+), (V\S+)/.exec(version);
  return {
    host,
    gpus: gpus
      .trim()
      .split('\n')
      .map(line => {
        const [name, driver] = line.split(',').map(p => p.trim());
        return { name, driver };
      }),
    nvcc: nvcc(),
    nvccRelease: release ? `${release[1]} ${release[2]}` : version.trim().split('\n').at(-1),
    flags: ['-O3', '-arch=' + (options.arch ?? 'sm_121')],
  };
}

export interface RemoteRun {
  host: string;
  hash: string;
  compiled: boolean;
  compileMs: number | null;
  runMs: number | null;
  exit: number;
  stdout: string;
  stderr: string;
  /** the files the program wrote under out/ */
  outputs: Map<string, Buffer>;
}
/**
 * Compile `source` (cached by its hash) and run it with `files` (runtime inputs, not part of the cache key) in its
 * working directory and `args`; return what it printed and the files it wrote under out/.
 */
export async function runRemote(
  source: string,
  files: Record<string, Buffer>,
  args: string[] = [],
  options: RemoteOptions & { timed?: boolean } = {},
): Promise<RemoteRun> {
  const host = remoteHost(options);
  const arch = options.arch ?? 'sm_121';
  const hash = createHash('sha256')
    .update(JSON.stringify([nvcc(), '-O3', arch]))
    .update(JSON.stringify(['main.cu', Buffer.byteLength(source)]))
    .update(source)
    .digest('hex');
  const dir = await mkdtemp(join(tmpdir(), 'ctk-tensor-cuda-'));
  try {
    await writeFile(join(dir, 'main.cu'), source);
    for (const [name, bytes] of Object.entries(files)) await writeFile(join(dir, name), bytes);
    const tar = await run('tar', ['-C', dir, '-cf', '-', '--', 'main.cu', ...Object.keys(files)]);
    if (tar.status !== 0) throw Error('tar: ' + tar.stderr);
    return await limited(() =>
      retried(async () => {
        const remote = `${remoteRoot}/run/${randomUUID()}`;
        let cleaned = false;
        try {
          await ssh(host, 'ssh copy', `mkdir -p ~/${remote} && tar -C ~/${remote} -xf -`, tar.stdout);
          const lock = options.timed ? 'flock ~/irwb-cuda/.gpu.lock ' : '';
          const script = [
            'set -e',
            `cd ~/${remote}`,
            `cache=~/${remoteRoot}/build/${hash}`,
            'compiled=0; c0=$(date +%s%N)',
            'mkdir -p "$cache"',
            'exec 9>"$cache/.lock"',
            'flock 9',
            'if [ ! -x "$cache/prog" ]; then',
            `  ${q(nvcc())} -O3 ${q('-arch=' + arch)} -o prog.tmp main.cu || exit 97`,
            '  mv prog.tmp "$cache/prog"',
            '  compiled=1',
            'fi',
            'ln "$cache/prog" prog',
            'exec 9>&-',
            'c1=$(date +%s%N); mkdir -p out',
            `r0=$(date +%s%N); status=0; ${lock}./prog ${args.map(q).join(' ')} || status=$?; r1=$(date +%s%N)`,
            'printf "\\n@@meta %s %s %s %s\\n" "$compiled" "$(( (c1 - c0) / 1000000 ))" "$(( (r1 - r0) / 1000000 ))" "$status"',
          ].join('\n');
          let r: Exit;
          try {
            r = await ssh(host, 'ssh run', 'bash -s', script);
          } catch (error) {
            if (error instanceof Dropped) throw error;
            // the compile failed (exit 97) or the script did: report what it said
            return {
              host,
              hash,
              compiled: false,
              compileMs: null,
              runMs: null,
              exit: 1,
              stdout: '',
              stderr: (error as Error).message,
              outputs: new Map(),
            };
          }
          const text = r.stdout.toString();
          const meta = /\n@@meta (\d) (\d+) (\d+) (\d+)\n?$/.exec(text);
          if (!meta) throw Error('ssh run: no result line in ' + JSON.stringify(text.slice(-400)));
          const get = await ssh(host, 'ssh fetch', `tar -C ~/${remote}/out -cf - . && rm -rf ~/${remote}`);
          cleaned = true;
          const out = await mkdtemp(join(dir, 'out-'));
          const untar = await run('tar', ['-C', out, '-xf', '-'], get.stdout);
          if (untar.status !== 0) throw Error('tar: ' + untar.stderr);
          const outputs = new Map<string, Buffer>();
          for (const name of ['results.bin']) {
            try {
              outputs.set(name, await readFile(join(out, name)));
            } catch {
              // the program wrote no result (it failed): the exit status says so
            }
          }
          return {
            host,
            hash,
            compiled: meta[1] === '1',
            compileMs: Number(meta[2]),
            runMs: Number(meta[3]),
            exit: Number(meta[4]),
            stdout: text.slice(0, meta.index),
            stderr: r.stderr,
            outputs,
          };
        } finally {
          if (!cleaned) await run('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '--', host, `rm -rf ~/${remote}`]);
        }
      }),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ---- the program's request and response ----

const magic = Buffer.from('TIXCUDA1');
const header = magic.length + 8;
export interface CudaResult {
  shape: number[];
  data: Float32Array;
  gpuMs: number;
  gates?: Record<string, 'fused' | 'unfused'>;
}
/** The request: magic, case count, then per case each parameter's dims (u64) and words (u32). */
export function encodeCases(fn: TixFn, all: readonly Tensors[]): Buffer {
  const params = metaOf(fn).params;
  const tensors = all.flatMap(inputs => {
    const dims = new Map<string, number>();
    const ordered = params.map(p => {
      const t = inputs[p.name];
      if (!t || t.shape.length !== p.shape.length || size(t.shape) !== t.data.length)
        throw Error('Invalid input shape or length for ' + p.name);
      for (const [i, d] of p.shape.entries()) {
        const key = plain(d);
        if (key === undefined) continue;
        if (dims.has(key) && dims.get(key) !== t.shape[i]) throw Error('Inconsistent input extent ' + key);
        dims.set(key, t.shape[i]);
      }
      return t;
    });
    for (const [i, p] of params.entries())
      if (p.shape.some((d, j) => value(d, dims) !== ordered[i].shape[j])) throw Error('Inconsistent affine shape for ' + p.name);
    return ordered;
  });
  const bytes = Buffer.alloc(header + tensors.reduce((n, t) => n + 8 * t.shape.length + 4 * t.data.length, 0));
  magic.copy(bytes);
  let offset = bytes.writeBigUInt64LE(BigInt(all.length), magic.length);
  for (const { shape, data } of tensors) {
    for (const d of shape) offset = bytes.writeBigUInt64LE(BigInt(d), offset);
    for (const w of new Uint32Array(data.buffer, data.byteOffset, data.length)) offset = bytes.writeUInt32LE(w, offset);
  }
  return bytes;
}
/** The response: magic, count, then per case the result's dims and words, the GPU time and one byte per gate. */
export function decodeResults(bytes: Buffer, count: number, rank: number, gates: readonly string[] = []): CudaResult[] {
  if (bytes.length < header || !bytes.subarray(0, magic.length).equals(magic)) throw Error('Invalid CUDA response header');
  if (bytes.readBigUInt64LE(magic.length) !== BigInt(count)) throw Error('Wrong CUDA response case count');
  const results: CudaResult[] = [];
  let offset = header;
  for (let c = 0; c < count; ++c) {
    if (rank * 8 > bytes.length - offset) throw Error('Short CUDA response shape');
    const shape = Array.from({ length: rank }, () => {
      const extent = Number(bytes.readBigUInt64LE(offset));
      offset += 8;
      return extent;
    });
    const n = size(shape);
    if (n > (bytes.length - offset - 8) / 4) throw Error('Short CUDA response data');
    const words = new Uint32Array(n);
    for (let i = 0; i < n; i++, offset += 4) words[i] = bytes.readUInt32LE(offset);
    const gpuMs = bytes.readDoubleLE(offset);
    offset += 8;
    if (!Number.isFinite(gpuMs) || gpuMs < 0) throw Error('Invalid CUDA event time');
    if (gates.length > bytes.length - offset) throw Error('Short CUDA gate response');
    const choices = Object.fromEntries(gates.map(name => [name, bytes[offset++] ? 'fused' : 'unfused'] as const));
    results.push({ shape, data: new Float32Array(words.buffer), gpuMs, ...(gates.length && { gates: choices }) });
  }
  if (offset !== bytes.length) throw Error('Trailing CUDA response bytes');
  return results;
}

/** Run a CUDA unit on a batch of cases, in one mode (a forced gate side, a forced variant) or by its launch rules. */
export async function runCuda(
  program: CudaProgram,
  fn: TixFn,
  all: readonly Tensors[],
  options: RemoteOptions & Mode & { benchmark?: boolean; timed?: boolean } = {},
): Promise<CudaResult[]> {
  const args = [
    ...(options.benchmark ? ['--benchmark'] : []),
    ...(options.gate ? ['--gate=' + options.gate] : []),
    ...(options.variant !== undefined ? ['--variant=' + options.variant] : []),
  ];
  const r = await runRemote(program.source, { 'inputs.bin': encodeCases(fn, all) }, args, options);
  const results = r.outputs.get('results.bin');
  if (r.exit !== 0 || !results) throw Error(`CUDA run failed (exit ${r.exit}): ${(r.stderr + '\n' + r.stdout).trim()}`);
  const gated = program.kernels.filter((k: CudaKernel) => k.select?.some(arm => 'gate' in arm)).map(k => k.name);
  return decodeResults(results, all.length, metaOf(fn).shape.length, gated);
}

export interface CudaCheck {
  ok: boolean;
  /** cases x modes compared */
  compared: number;
  modes: Mode[];
  reason?: string;
}
/**
 * The CUDA unit of `fn` against its f32 meaning on the GPU: every sample case (check.ts `cudaCases`) in every mode
 * (`modesOf`), bit for bit, NaN as a class.
 */
export async function checkCuda(fn: TixFn, program: CudaProgram, options: RemoteOptions = {}): Promise<CudaCheck> {
  const samples = cudaCases(fn);
  if (!samples.length) throw Error('No CUDA check cases for ' + fn.name);
  const modes = modesOf(program.kernels);
  const results = await Promise.all(modes.map(mode => runCuda(program, fn, samples.map(s => s.inputs), { ...options, ...mode })));
  for (const [m, mode] of modes.entries())
    for (const [i, s] of samples.entries()) {
      const verdict = compareCuda(s.reference, results[m][i]);
      if (!verdict.ok)
        return {
          ok: false,
          compared: samples.length * modes.length,
          modes,
          reason: `${JSON.stringify({ shape: s.shapeValues, stream: s.stream, ...mode })}: ${verdict.reason}`,
        };
    }
  return { ok: true, compared: samples.length * modes.length, modes };
}
