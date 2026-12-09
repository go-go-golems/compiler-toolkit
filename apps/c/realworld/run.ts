// run.ts — every run of a program on every engine, each in a fresh directory, and the judgement of each against the
// run's check and the reference build:
//
//   interp   mid's interpreter (apps/wasm's runWasi), in a child process that reads the program (midfile.ts): the
//            run's directory loaded into a MemFS and written back after the run (memdir.ts)
//   native   ctk-backend's native backend, the program compiled to a shared object once, run by apps/wasm's native WASI host with
//            --dir (openat2 confined)
//   rv32emu  ctk-backend's RV32 backend on packages/rv32's emulator, in a child process, with a MemFS as interp
//   v8       ctk-c's program emitted as Wasm (wasmBinary, once per program; with --roundtrip the same module), on
//            node's WebAssembly, in a child process, with the interpreter's WASI host (wasi-host.ts) and a MemFS as interp
//   ref      the reference build (clang + ctk-c's library; a Wasm binary), compiled by the native engine and run as
//            native
//
// A run's directory is <work>/<project>/<program>/<run>/<engine>/root, emptied and filled from the run's `files` before
// the run; stdout and stderr are kept beside it. Only modules run, only in these engines; nothing runs from the
// project's tree. At most `jobs` child processes at a time.

import { spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { WASM3, globalTypes, keepGcRoots } from "@go-go-golems/ctk-mid";
import type { ModuleMeta } from "@go-go-golems/ctk-mid";
import { compile as compileWasm } from "@go-go-golems/ctk-wasm";
import { runWasi } from "@go-go-golems/ctk-wasm/run/interp";
import { jsImports, TRAP_EXIT, WasiExit, wasiHost } from "@go-go-golems/ctk-wasm/wasi";
import type { WasiOptions, WasiResult } from "@go-go-golems/ctk-wasm/wasi";
import { readProgram } from "../src/run/midfile.ts";
import { runRv32Emu } from "../src/run/rv32emu.ts";
import { loadDir, saveDir } from "../src/run/memdir.ts";
import {
  buildWasiHost,
  compileNative,
  hostFlags,
  NATIVE_OUT,
} from "@go-go-golems/ctk-wasm/run/native";
import { flags, sharedOptions } from "./build.ts";
import { pathOf } from "./manifest.ts";
import type { Engine, ProgramSpec, Project, RunSpec } from "./manifest.ts";
import type { FailClass } from "./classify.ts";

const self = fileURLToPath(import.meta.url);

/** the child's exit status for mid's UBError (as CTK-008's corpus runner) */
export const UB_EXIT = 70;

/** node's WebAssembly (apps/c's type-checking lib has no WebAssembly namespace) */
const WA = (globalThis as unknown as {
  WebAssembly: {
    Module: new (b: Uint8Array) => object;
    Instance: new (m: object, imports: object) => { exports: Record<string, unknown> };
    Memory: new (d: { initial: number }) => { buffer: ArrayBuffer };
    RuntimeError: new () => Error;
  };
}).WebAssembly;

/** run a WASI command (a Wasm binary exporting `_start`) on node's WebAssembly with wasi-host.ts's host */
export function runWasiV8(bytes: Uint8Array, opts: WasiOptions): WasiResult {
  const host = wasiHost(opts);
  const inst = new WA.Instance(new WA.Module(bytes), { wasi_snapshot_preview1: jsImports(host) });
  const memory = inst.exports["memory"] as { buffer: ArrayBuffer } | undefined;
  if (!memory) throw new Error("v8: the module exports no memory");
  host.bindBytes(() => new Uint8Array(memory.buffer));
  try {
    (inst.exports["_start"] as () => void)();
  } catch (x) {
    if (x instanceof WasiExit) return { code: x.code, stdout: "", stderr: "" };
    if (x instanceof WA.RuntimeError) {
      opts.write?.(2, new TextEncoder().encode(`wasm trap: ${(x as Error).message}\n`));
      return { code: TRAP_EXIT, trap: (x as Error).message, stdout: "", stderr: "" };
    }
    throw x;
  }
  return { code: 0, stdout: "", stderr: "" };
}

// ------------------------------------------------------------------ the child process of interp, rv32emu and v8
//   run.ts --child interp|rv32emu|v8 PROGRAM.mid|MODULE.wasm ROOT STDIN|- ENV.json ARGV0 [ARG…]
// CTK_RV32_STEPS in the child's environment: the RV32 emulator's instruction budget (a run's `rv32Steps`)
if (process.argv[2] === "--child" && resolve(process.argv[1] ?? "") === self) {
  const [engine, file, root, stdin, env, ...args] = process.argv.slice(3);
  const fs = loadDir(root);
  const opts = {
    args,
    env: JSON.parse(env) as string[],
    stdin:
      stdin === "-" ? new Uint8Array(0) : new Uint8Array(readFileSync(stdin)),
    fs,
    write: (fd: number, b: Uint8Array) => void writeSync(fd, b),
  };
  const stepLimit = Number(process.env["CTK_RV32_STEPS"] ?? "") || undefined;
  try {
    const r =
      engine === "v8"
        ? runWasiV8(new Uint8Array(readFileSync(file)), opts)
        : engine === "rv32emu"
          ? runRv32Emu(readProgram(file), { ...opts, stepLimit })
          : runWasi(readProgram(file), opts);
    process.exitCode = r.code;
  } catch (e) {
    if ((e as Error).name !== "UBError") throw e;
    writeSync(2, `UBError: ${(e as Error).message}\n`);
    process.exitCode = UB_EXIT;
  }
  saveDir(fs, root);
}

/** what a process did */
export interface Raw {
  code: number | null;
  signal: string | null;
  timedOut: boolean;
  stdout: Buffer;
  stderr: Buffer;
  ms: number;
}

/** run a command with a timeout; stdout and stderr kept (up to 64 MiB each); `env` is added to this process's, `cwd` is
   the child's working directory */
export function exec(
  cmd: string,
  args: string[],
  timeout: number,
  stdin: Buffer | null,
  { env, cwd }: { env?: Record<string, string>; cwd?: string } = {},
): Promise<Raw> {
  return new Promise((res) => {
    const t0 = performance.now();
    const child = spawn(cmd, args, {
      stdio: [stdin ? "pipe" : "ignore", "pipe", "pipe"],
      env: env ? { ...process.env, ...env } : undefined,
      cwd,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let no = 0,
      ne = 0;
    child.stdout!.on(
      "data",
      (b: Buffer) => void ((no += b.length) < 1 << 26 && out.push(b)),
    );
    child.stderr!.on(
      "data",
      (b: Buffer) => void ((ne += b.length) < 1 << 26 && err.push(b)),
    );
    if (stdin) {
      child.stdin!.on("error", () => {});
      child.stdin!.end(stdin);
    }
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeout);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      res({
        code,
        signal,
        timedOut,
        stdout: Buffer.concat(out),
        stderr: Buffer.concat(err),
        ms: performance.now() - t0,
      });
    });
  });
}

/** `fn` over `items`, `jobs` at a time */
export async function pool<T, R>(
  items: T[],
  jobs: number,
  fn: (t: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(jobs, items.length)) }, worker),
  );
  return results;
}

export const DEFAULT_TIMEOUT: Record<Engine | "ref", number> = {
  interp: 600000,
  rv32emu: 600000,
  v8: 120000,
  native: 120000,
  ref: 120000,
};

/** one engine's run of one program's run */
export interface Task {
  p: Project;
  program: string;
  run: RunSpec;
  engine: Engine | "ref";
  /** the program (midfile.ts), the native shared object (native, and the reference's for 'ref'), or the Wasm binary (v8) */
  module: string;
  /** <work>/<project>/<program>/<run>/<engine> */
  dir: string;
}

/** fill the run's directory: its files copied in (never outside it), its directories made */
export function prepare(t: Task): string {
  const root = join(t.dir, "root");
  rmSync(t.dir, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const inside = (rel: string) => {
    const to = resolve(root, rel);
    if (to !== root && !to.startsWith(root + "/"))
      throw new Error(`${t.p.m.name}: ${rel} is outside the run's directory`);
    return to;
  };
  for (const f of t.run.files ?? [])
    cpSync(pathOf(t.p, f.from), inside(f.to ?? f.from.replace(/^ours:/, "")), {
      recursive: true,
      dereference: true,
    });
  for (const d of t.run.mkdirs ?? []) mkdirSync(inside(d), { recursive: true });
  return root;
}

/** run one task; stdout and stderr are written next to its root */
export async function runTask(t: Task): Promise<Raw> {
  const root = prepare(t);
  const timeout = t.run.timeout?.[t.engine] ?? DEFAULT_TIMEOUT[t.engine];
  const argv = [`${t.program}`, ...(t.run.args ?? [])];
  const env = t.run.env ?? [];
  const stdinFile = t.run.stdin ? pathOf(t.p, t.run.stdin) : null;
  const stdin = stdinFile ? readFileSync(stdinFile) : null;
  let r: Raw;
  if (t.engine === "interp" || t.engine === "rv32emu" || t.engine === "v8") {
    const steps =
      t.engine === "rv32emu" && t.run.rv32Steps
        ? { CTK_RV32_STEPS: String(t.run.rv32Steps) }
        : undefined;
    r = await exec(
      process.execPath,
      [
        "--conditions=ctk-source",
        "--stack-size=4000",
        self,
        "--child",
        t.engine,
        t.module,
        root,
        stdinFile ?? "-",
        JSON.stringify(env),
        ...argv,
      ],
      timeout,
      null,
      { env: steps },
    );
  } else
    r = await exec(
      buildWasiHost(NATIVE_OUT),
      [...hostFlags({ dir: root, env }, "--"), t.module, ...argv],
      timeout,
      stdin ?? Buffer.alloc(0),
    );
  writeFileSync(join(t.dir, "stdout"), r.stdout);
  writeFileSync(join(t.dir, "stderr"), r.stderr);
  writeFileSync(
    join(t.dir, "status.json"),
    JSON.stringify({
      code: r.code,
      signal: r.signal,
      timedOut: r.timedOut,
      ms: Math.round(r.ms),
    }),
  );
  return r;
}

/** the native engine's shared object for a program (a .mid file of ctk-c's, or the reference's .wasm; compiled in
   this process); null and the error when it fails */
export function nativeModule(file: string, so: string, gcRoots?: boolean | string[]): string | null {
  try {
    // the runtime the shared object links with (libctkwasm.so) is built with the host: a fresh tree has neither
    buildWasiHost(NATIVE_OUT);
    if (file.endsWith(".wasm")) {
      const bytes = new Uint8Array(readFileSync(file));
      if (gcRoots) {
        // for the WASI host's imports, which cannot throw (as compileNative compiles a binary)
        const program = compileWasm(bytes, WASM3, { importsThrow: false });
        const stack = program.module.exports.find(e => e.kind === "global" && e.name === "__stack_pointer");
        const type = stack && globalTypes(program.module)[stack.index];
        if (!stack || type?.type !== "i32" || !type.mutable)
          throw new Error("GC root stores need a mutable i32 __stack_pointer export");
        const meta = program.ir.meta as ModuleMeta;
        const collectors = gcRoots === true ? [] : gcRoots;
        for (const collector of collectors)
          if (!meta.fnNames.includes(collector)) throw new Error(`missing reference GC collector ${collector}`);
        meta.stackPointer = stack.index;
        keepGcRoots(program.ir, { collectors });
        compileNative(program, so, NATIVE_OUT);
      } else compileNative(bytes, so, NATIVE_OUT);
    } else compileNative(readProgram(file), so, NATIVE_OUT);
    return null;
  } catch (e) {
    return String((e as Error).message).split("\n")[0];
  }
}

/** the native engine's shared object for a program's reference build (clang's .wasm), compiled as the program's
   manifest says: with -fgc-roots, the values live across a call that may collect are stored where its collector scans.
   Every runner of the reference (the ladder, tools/bench) compiles it through here, so none can leave the roots out */
export function referenceModule(p: Project, prog: ProgramSpec, wasm: string, so: string): string | null {
  return nativeModule(wasm, so, sharedOptions(flags(p, prog).shared).gcRoots);
}

// ------------------------------------------------------------------ judging
export interface Verdict {
  status: "pass" | "fail";
  class?: FailClass;
  /** the first difference, or what went wrong */
  detail?: string;
  /** how the run compared with the reference's: equal, different, or not compared */
  reference: "same" | "differs" | "none";
}

const latin1 = (b: Buffer) => b.toString("latin1");

/** the first line where a and b differ, as `line N: got …, expected …` */
export function firstDifference(got: string, want: string): string {
  const a = got.split("\n"),
    b = want.split("\n");
  let k = 0;
  while (k < a.length && k < b.length && a[k] === b[k]) k++;
  const show = (s: string | undefined) =>
    s === undefined
      ? "<end>"
      : JSON.stringify(s.length > 100 ? s.slice(0, 100) + "…" : s);
  return `line ${k + 1}: got ${show(a[k])}, expected ${show(b[k])}`;
}

/** stdout without the lines the check ignores */
function filtered(out: string, ignore: string[]): string {
  if (!ignore.length) return out;
  const res = ignore.map((r) => new RegExp(r));
  return out
    .split("\n")
    .filter((l) => !res.some((re) => re.test(l)))
    .join("\n");
}

/** how the process ended, when that alone decides (a timeout, a trap, a crashed or refusing engine) */
function ending(r: Raw): Verdict | null {
  const err = latin1(r.stderr);
  if (r.timedOut)
    return {
      status: "fail",
      class: "timeout",
      detail: `after ${Math.round(r.ms / 1000)} s`,
      reference: "none",
    };
  if (r.code === null)
    return {
      status: "fail",
      class: "engine error",
      detail: `killed by ${r.signal}`,
      reference: "none",
    };
  if (r.code === 134 && /wasm trap/.test(err))
    return {
      status: "fail",
      class: "trap",
      detail: err.split("\n").find((l) => l.includes("wasm trap")),
      reference: "none",
    };
  if (r.code === UB_EXIT && /^UBError: /m.test(err))
    return {
      status: "fail",
      class: "undefined behaviour",
      detail: err.split("\n").find((l) => l.startsWith("UBError: ")),
      reference: "none",
    };
  if (r.code === 2 && /^ctkc-wasi[: ]/m.test(err))
    return {
      status: "fail",
      class: "engine error",
      detail: err.split("\n")[0],
      reference: "none",
    };
  if (r.code !== 0 && /^(Error|RangeError|TypeError): /m.test(err))
    return {
      status: "fail",
      class: "engine error",
      detail: err.split("\n").find((l) => /Error: /.test(l)),
      reference: "none",
    };
  return null;
}

/** the run's own check (exit code and stdout) */
function ownCheck(run: RunSpec, r: Raw): Verdict | null {
  const out = latin1(r.stdout);
  const want = run.check.exit ?? 0;
  if (run.check.stdoutEquals !== undefined && out !== run.check.stdoutEquals)
    return {
      status: "fail",
      class: "wrong output",
      detail: `stdout differs from ${run.check.stdoutFile ?? "the expected text"}, ${firstDifference(out, run.check.stdoutEquals)}${r.code !== want ? ` (exit ${r.code})` : ""}`,
      reference: "none",
    };
  for (const s of run.check.stdoutContains ?? [])
    if (!out.includes(s))
      return {
        status: "fail",
        class: "wrong output",
        detail: `stdout lacks ${JSON.stringify(s)}${r.code !== want ? ` (exit ${r.code})` : ""}`,
        reference: "none",
      };
  for (const s of run.check.stdoutNotContains ?? [])
    if (out.includes(s))
      return {
        status: "fail",
        class: "wrong output",
        detail: `stdout has ${JSON.stringify(s)}`,
        reference: "none",
      };
  for (const s of run.check.stderrContains ?? [])
    if (!latin1(r.stderr).includes(s))
      return {
        status: "fail",
        class: "wrong output",
        detail: `stderr lacks ${JSON.stringify(s)}${r.code !== want ? ` (exit ${r.code})` : ""}`,
        reference: "none",
      };
  if (run.check.stderrEmpty && r.stderr.length)
    return {
      status: "fail",
      class: "wrong output",
      detail: `stderr: ${latin1(r.stderr).split("\n")[0].slice(0, 120)}`,
      reference: "none",
    };
  if (r.code !== want)
    return {
      status: "fail",
      class: "wrong output",
      detail: `exit ${r.code}, expected ${want}: ${latin1(r.stderr).split("\n")[0].slice(0, 120)}`,
      reference: "none",
    };
  return null;
}

/** judge an engine's run (and, for the reference itself, only by the run's own check) */
export function judge(
  run: RunSpec,
  r: Raw,
  dir: string,
  ref: { raw: Raw; dir: string } | null,
  isRef = false,
): Verdict {
  const end = ending(r);
  if (end) return end;
  const own = ownCheck(run, r);
  if (own) return own;
  if (isRef || !run.check.reference || !ref)
    return { status: "pass", reference: "none" };
  if (ending(ref.raw) || ownCheck(run, ref.raw))
    return { status: "pass", reference: "none" }; // the oracle failed: reported on its own row
  const ignore = run.check.ignoreLines ?? [];
  const a = filtered(latin1(r.stdout), ignore),
    b = filtered(latin1(ref.raw.stdout), ignore);
  if (a !== b)
    return {
      status: "fail",
      class: "wrong output",
      detail: `stdout differs from the reference's, ${firstDifference(a, b)}`,
      reference: "differs",
    };
  if (r.code !== ref.raw.code)
    return {
      status: "fail",
      class: "wrong output",
      detail: `exit ${r.code}, the reference's ${ref.raw.code}`,
      reference: "differs",
    };
  for (const o of run.check.outputs ?? []) {
    const x = join(dir, "root", o),
      y = join(ref.dir, "root", o);
    if (!existsSync(x) || !existsSync(y)) {
      if (existsSync(x) !== existsSync(y))
        return {
          status: "fail",
          class: "wrong output",
          detail: `${o}: ${existsSync(x) ? "made, the reference did not make it" : "not made"}`,
          reference: "differs",
        };
      continue;
    }
    if (!readFileSync(x).equals(readFileSync(y)))
      return {
        status: "fail",
        class: "wrong output",
        detail: `${o} differs from the reference's`,
        reference: "differs",
      };
  }
  return { status: "pass", reference: "same" };
}
