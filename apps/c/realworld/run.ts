// run.ts — every run of a program on every engine, each in a fresh directory, and the judgement of each against the
// run's check and the reference build:
//
//   interp   apps/wasm's interpreter (src/wasi.ts), in a child process: the run's directory loaded into a MemFS and
//            written back after the run (memdir.ts)
//   native   apps/wasm's x86-64 backend, the module compiled to a shared object once per program, run by
//            native/wasi-host.c with --dir (openat2 confined)
//   rv32emu  apps/wasm's RV32 backend on packages/rv32's emulator, in a child process, with a MemFS as interp
//   wazero   tools/wazero-run with -dir (only when asked for: CTK-011 stopped work on wazero)
//   ref      the reference build (clang + ctk-c's library), compiled by the native engine and run as native
//
// A run's directory is <work>/<project>/<program>/<run>/<engine>/root, emptied and filled from the run's `files` before
// the run; stdout and stderr are kept beside it. Only modules run, only in these engines; nothing runs from the
// project's tree. At most `jobs` child processes at a time; before the runs, the harness waits until no timed
// benchmark runs on the machine (~/.cache/ctk-timing.active, CTK-008's rule).

import { execFileSync, spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { runWasi } from "../src/wasi.ts";
import { runRv32Emu } from "../src/rv32emu.ts";
import { loadDir, saveDir } from "../src/memdir.ts";
import {
  buildWasiHost,
  compileNative,
  hostFlags,
  NATIVE_OUT,
} from "../src/native.ts";
import { WAZERO_RUN } from "../src/wazero.ts";
import { pathOf } from "./manifest.ts";
import type { Engine, Project, RunSpec } from "./manifest.ts";
import type { FailClass } from "./classify.ts";

const self = fileURLToPath(import.meta.url);

// ------------------------------------------------------------------ the child process of interp and rv32emu
//   run.ts --child interp|rv32emu MODULE.wasm ROOT STDIN|- ENV.json ARGV0 [ARG…]
// CTK_RV32_STEPS in the child's environment: the RV32 emulator's instruction budget (a run's `rv32Steps`)
if (process.argv[2] === "--child" && resolve(process.argv[1] ?? "") === self) {
  const [engine, wasm, root, stdin, env, ...args] = process.argv.slice(3);
  const fs = loadDir(root);
  const opts = {
    args,
    env: JSON.parse(env) as string[],
    stdin:
      stdin === "-" ? new Uint8Array(0) : new Uint8Array(readFileSync(stdin)),
    fs,
    write: (fd: number, b: Uint8Array) => void writeSync(fd, b),
  };
  const bytes = new Uint8Array(readFileSync(wasm));
  const stepLimit = Number(process.env["CTK_RV32_STEPS"] ?? "") || undefined;
  const r =
    engine === "rv32emu"
      ? runRv32Emu(bytes, { ...opts, stepLimit })
      : runWasi(bytes, opts);
  saveDir(fs, root);
  process.exitCode = r.code;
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

/** wait until no timed benchmark runs on the machine */
export async function waitForQuietMachine(
  say: (s: string) => void = () => {},
): Promise<void> {
  // on uu, timed runs have CPUs of their own (19-uu-timed.sh pins them; ~/ctk-uu/env keeps everything else away), so
  // throughput work need not wait for them: CTK_NO_TIMING_WAIT=1
  if (process.env["CTK_NO_TIMING_WAIT"]) return;
  const marker = join(homedir(), ".cache", "ctk-timing.active");
  const busy = () => {
    if (existsSync(marker)) return true;
    try {
      execFileSync(
        "pgrep",
        ["-f", "^(node [^ ]*bench/run\\.ts|[^ ]*/bench-(native|wazero)( |$))"],
        { stdio: "ignore" },
      );
      return true;
    } catch {
      return false;
    }
  };
  let said = false;
  while (busy()) {
    if (!said)
      say("waiting: a timed benchmark is running (~/.cache/ctk-timing.active)");
    said = true;
    await new Promise((r) => setTimeout(r, 15000));
  }
}

export const DEFAULT_TIMEOUT: Record<Engine | "ref", number> = {
  interp: 600000,
  rv32emu: 600000,
  native: 120000,
  wazero: 120000,
  ref: 120000,
};

/** one engine's run of one program's run */
export interface Task {
  p: Project;
  program: string;
  run: RunSpec;
  engine: Engine | "ref";
  /** the module, or the native shared object (native, and the reference's for 'ref') */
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
  if (t.engine === "interp" || t.engine === "rv32emu") {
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
  } else if (t.engine === "native" || t.engine === "ref")
    r = await exec(
      buildWasiHost(NATIVE_OUT),
      [...hostFlags({ dir: root, env }, "--"), t.module, ...argv],
      timeout,
      stdin ?? Buffer.alloc(0),
    );
  else
    r = await exec(
      WAZERO_RUN,
      [...hostFlags({ dir: root, env }, "-"), t.module, ...argv],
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

/** the native engine's shared object for a module (compiled in this process); null and the error when it fails */
export function nativeModule(wasm: string, so: string): string | null {
  try {
    // the runtime the shared object links with (libctkwasm.so) is built with the host: a fresh tree has neither
    buildWasiHost(NATIVE_OUT);
    compileNative(new Uint8Array(readFileSync(wasm)), so, NATIVE_OUT);
    return null;
  } catch (e) {
    return String((e as Error).message).split("\n")[0];
  }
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
  if (r.code === 2 && /^(ctkc-wasi|wazero-run)[: ]/m.test(err))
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
