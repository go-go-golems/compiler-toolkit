// time.ts — the `time` step (CTK-011, the user: "we do want native performance measurements"): every program with a
// `workload` in its manifest, built four ways and timed, one run at a time:
//
//   gcc         gcc -O2, native, with the machine's C library
//   clang       clang -O2, native
//   clang-wasm  clang --target=wasm32 -O2 with ctk-c's C library (the reference build), on apps/wasm's x86-64 backend
//   ctk-c       ctk-c -O1 on apps/wasm's x86-64 backend
//
// Each build runs the workload `repeat` times (default 5), each run in a fresh directory, checked by the workload's
// check; the median wall time counts, and the ratios are against gcc. Native builds are of the ladder's pinned
// releases only (the user: "you can build and run it, it's vetted source"), in $CTK_THIRD_PARTY/native/<project>/
// <program>/, never in the repository. Timed runs belong on uu's reserved timing CPU only (CTK-011
// scripts/02-time-on-uu.sh through 19-uu-timed.sh: one lock, pinned to CPU 15, interference and clock recorded).

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  buildCtkc,
  buildRef,
  buildRefLibc,
  flags,
  haveReference,
} from "./build.ts";
import { expandSources, pathOf, programs, thirdParty } from "./manifest.ts";
import type { Project, ProgramSpec, RunSpec } from "./manifest.ts";
import { exec, judge, nativeModule, prepare } from "./run.ts";
import { buildWasiHost, hostFlags, NATIVE_OUT } from "../src/native.ts";

export const BUILDS = ["gcc", "clang", "clang-wasm", "ctk-c"] as const;
export type Build = (typeof BUILDS)[number];

export interface Timing {
  project: string;
  program: string;
  build: Build;
  /** wall milliseconds of each run, in order */
  ms: number[];
  median: number | null;
  /** why the build or a run failed */
  error?: string;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length
    ? s.length % 2
      ? s[(s.length - 1) / 2]
      : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
    : null;
};

const have = (cmd: string) => {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

/** gcc or clang -O2 of the program, natively */
function buildNative(
  cc: string,
  p: Project,
  prog: ProgramSpec,
  out: string,
): string | null {
  const { include, defines } = flags(p, prog);
  try {
    execFileSync(
      cc,
      [
        "-O2",
        "-w",
        "-o",
        out,
        ...include.flatMap((i) => ["-I", i]),
        ...Object.entries(defines).map(([k, v]) => `-D${k}=${v}`),
        ...expandSources(p, prog.sources),
        "-lm",
      ],
      { stdio: "pipe", maxBuffer: 1 << 24 },
    );
    return null;
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr ?? (e as Error).message)
      .trim()
      .split("\n")
      .slice(0, 3)
      .join(" ");
  }
}

export interface TimeOptions {
  work: string;
  thirdParty?: string;
  builds?: Build[];
  programs?: string[];
  log: (s: string) => void;
}

/** build and time every program of `projects` that has a workload; the timings, also in <work>/timings.json */
export async function timeProjects(
  projects: Project[],
  o0: TimeOptions,
): Promise<Timing[]> {
  const o = { ...o0, work: resolve(o0.work) }; // absolute: each run's working directory is its own root
  const builds = (o.builds ?? [...BUILDS]).filter((b) => {
    const ok =
      b === "gcc"
        ? have(process.env["CC"] || "gcc")
        : b === "clang"
          ? have(process.env["CLANG"] ?? "clang")
          : b === "clang-wasm"
            ? haveReference()
            : true;
    if (!ok) o.log(`time: no ${b} build (its compiler is not there)`);
    return ok;
  });
  const host = buildWasiHost(NATIVE_OUT);
  const libc = builds.includes("clang-wasm")
    ? await buildRefLibc(join(o.work, "ref-libc"))
    : [];
  const out: Timing[] = [];
  for (const p of projects)
    for (const prog0 of programs(p.m)) {
      const w = prog0.workload;
      if (!w || (o.programs?.length && !o.programs.includes(prog0.name)))
        continue;
      const prog: ProgramSpec = {
        ...prog0,
        defines: { ...(prog0.defines ?? {}), ...(w.defines ?? {}) },
      };
      const dir = join(o.work, p.m.name, prog.name, "time");
      const ndir = join(
        o.thirdParty ?? thirdParty(),
        "native",
        p.m.name,
        prog.name,
      );
      mkdirSync(dir, { recursive: true });
      mkdirSync(ndir, { recursive: true });
      const run: RunSpec = { ...w, name: "time" };
      for (const b of builds) {
        const t: Timing = {
          project: p.m.name,
          program: prog.name,
          build: b,
          ms: [],
          median: null,
        };
        out.push(t);
        // the build, and how to start one run of it in a directory
        let launch: ((root: string) => [string, string[]]) | null = null;
        if (b === "gcc" || b === "clang") {
          const bin = join(ndir, b);
          const err = buildNative(
            b === "gcc"
              ? process.env["CC"] || "gcc"
              : (process.env["CLANG"] ?? "clang"),
            p,
            prog,
            bin,
          );
          if (err) t.error = `build: ${err}`;
          else launch = () => [bin, [...(w.args ?? [])]];
        } else {
          const wasm = join(dir, `${b}.wasm`);
          const r =
            b === "ctk-c"
              ? buildCtkc(p, prog, wasm)
              : await buildRef(p, prog, wasm, join(dir, "ref-obj"), libc);
          const so = join(dir, `${b}.so`);
          const err = r.ok ? nativeModule(wasm, so) : `build: ${r.error}`;
          if (err) t.error = err;
          else
            launch = (root) => [
              host,
              [
                ...hostFlags({ dir: root, env: w.env }, "--"),
                so,
                prog.name,
                ...(w.args ?? []),
              ],
            ];
        }
        if (!launch) {
          o.log(`time ${p.m.name}/${prog.name} ${b}: ${t.error}`);
          continue;
        }
        const input = w.stdin ? readFileSync(pathOf(p, w.stdin)) : null;
        for (let i = 0; i < (w.repeat ?? 5); i++) {
          const rdir = join(dir, b);
          const root = prepare({
            p,
            program: prog.name,
            run,
            engine: "native",
            module: "",
            dir: rdir,
          });
          const [cmd, args] = launch(root);
          const raw = await exec(
            cmd,
            args,
            w.timeout?.native ?? 600000,
            input,
            { cwd: root },
          );
          writeFileSync(join(rdir, "stdout"), raw.stdout);
          const v = judge(run, raw, rdir, null, true);
          if (v.status !== "pass") {
            t.error = `run ${i + 1}: ${v.class}: ${v.detail}`;
            break;
          }
          t.ms.push(Math.round(raw.ms * 10) / 10);
        }
        t.median = t.error ? null : median(t.ms);
        o.log(
          `time ${p.m.name}/${prog.name} ${b}: ${t.error ?? `${t.median} ms (${t.ms.join(", ")})`}`,
        );
      }
    }
  writeFileSync(join(o.work, "timings.json"), JSON.stringify(out, null, 1));
  return out;
}
