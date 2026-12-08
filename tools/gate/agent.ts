// agent.ts — the gate on one host: a gated job, started by the host's executor (src/hostd.ts) in the tree under test,
// so that the tree's own job code, runners and reporter run (job.ts):
//
//   node tools/gate/agent.ts --job DIR     run the job described by DIR/job.json (job.ts runJob)
//   node tools/gate/agent.ts --list        read {tree, root, env, suites} on stdin, print each suite's items (job.ts)
//
// It also says which toolchain this host's jobs run with (`toolchain`): the executor sends it in its hello, and the
// planner puts the versions a suite declares into its fingerprint (inputs.ts).
//
// (Until CTK-029 phase 7 this file was also the old in-process driver's agent, which took a whole plan on stdin, held a
// slot of the host and ran every suite itself; gated's scheduler does that now.)

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Toolchain } from './types.ts';

/** `~/x` → $HOME/x */
export const expand = (p: string): string => (p === '~' ? homedir() : p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

function firstLine(cmd: string, args: string[], env: NodeJS.ProcessEnv): string | null {
  try {
    return execFileSync(cmd, args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 }).split('\n')[0]!.trim() || null;
  } catch {
    return null;
  }
}

/** the versions this host's runs depend on */
export function toolchain(env: NodeJS.ProcessEnv): Toolchain {
  const clang = env['CLANG'] || 'clang';
  return {
    node: process.version,
    npm: firstLine('npm', ['--version'], env) ?? undefined,
    arch: process.arch,
    platform: process.platform,
    tools: {
      cc: firstLine(env['CC'] || 'cc', ['--version'], env),
      clang: firstLine(clang, ['--version'], env),
      gcc: firstLine('gcc', ['-dumpfullversion'], env),
      make: firstLine('make', ['--version'], env),
      // wasi-sdk where one is installed (its VERSION file's first line); no suite uses one today
      'wasi-sdk': env['WASI_SDK_PATH'] && existsSync(join(env['WASI_SDK_PATH'], 'VERSION')) ? readFileSync(join(env['WASI_SDK_PATH'], 'VERSION'), 'utf8').split('\n')[0]!.trim() : null,
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  if (mode !== '--job' && mode !== '--list') {
    process.stderr.write("agent.ts --job DIR | --list (started by gated's executor, src/hostd.ts)\n");
    process.exitCode = 2;
  } else {
    const job = await import('./job.ts');
    process.exitCode = mode === '--job' ? await job.runJob(process.argv[3] ?? '') : await job.listMode();
  }
}
