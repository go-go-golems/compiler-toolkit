#!/usr/bin/env node
// gate — the gate's one command (README.md): `npm run gate -- COMMAND …` from anywhere in the repository.
//
//   plan EVENT …        what an event requires of this tree (src/plan.ts); nothing runs
//   test | checkpoint | pr | integrate | sweep | campaign | timing …
//                       plan, upload, submit to gated, wait for the verdict (src/cli.ts)
//   wait | status | explain | ledger | log | cancel | hosts | server …    the server's requests and hosts (src/cli.ts)
//   link FILE…|DIR | unlink [NAME…] | config      the repository's configuration, .gate.d/ (load.ts)

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = `gate: a command:
  npm run gate -- test          while working: the checks of what you changed (agents)
  npm run gate -- checkpoint    at a milestone (agents)
  npm run gate -- pr | integrate   a pull request's final tree, a combined branch (the coordinator)
  npm run gate -- EVENT --here  run it on this machine, in-process (CI, the laptop)
  npm run gate -- plan EVENT    what an event would run; nothing runs
  npm run gate -- wait ID | status | explain ID | ledger ID | log ID | cancel ID | hosts | server up|down|status
  npm run gate -- status --head  what is proven about this tree, and what the next event lacks
  npm run gate -- config        the loaded .gate.d/ files and what each declares
  npm run gate -- link FILE…|DIR    a worktree's own .gate.d/ files, as .local symlinks (git-ignored)
  npm run gate -- unlink [NAME…]    remove them
`;

export async function main(args: string[]): Promise<number> {
  const cmd = args[0];
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    process.stderr.write(USAGE);
    return cmd ? 0 : 2;
  }
  if (cmd === 'plan') return (await import('../src/plan.ts')).main(args.slice(1));
  return (await import('../src/cli.ts')).main(args);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (e) {
    // a usage error (an unknown host, a --suites pattern that names no suite): one line, not a stack, and a failure
    process.stderr.write(`gate: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 2;
  }
}
