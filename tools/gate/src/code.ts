// code.ts — the gate's own code as a hash, so that a request records which scheduler and executors ran it and a client
// can tell when they are not its tree's (CTK-033 B4). The server hashes the copy it runs from (gated/app/<tool>/, which
// `server up` wrote), the client its tree's tools/gate, with the same rule: every file under the gate's directory but
// its tests, its documentation, its examples, the simulator and anything installed or built. What the job itself runs
// (agent.ts --job) is always the tree's own copy; the hash is about the server's and the executors' code.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Event } from '../types.ts';

/** directories under the gate's that no server or executor runs: a change there changes nothing the hash stands for */
const SKIP = new Set(['node_modules', 'out', 'test', 'docs', 'examples', 'sim']);

/** whether a path under the gate's directory (relative to it, `/`-separated) is part of the code the hash covers */
export function isGateCode(rel: string): boolean {
  const parts = rel.split('/');
  return !SKIP.has(parts[0]!) && !rel.endsWith('.md') && !parts.some(p => p.startsWith('.'));
}

/** the hash of the gate's code in `dir`: sha256 over each covered file's path and bytes, in path order */
export function gateCode(dir: string): string {
  const files: string[] = [];
  const walk = (rel: string): void => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (!isGateCode(r)) continue;
      if (e.isDirectory()) walk(r);
      else if (e.isFile()) files.push(r);
    }
  };
  walk('');
  const h = createHash('sha256');
  for (const f of files.sort()) h.update(`${f}\0`).update(readFileSync(join(dir, f))).update('\0');
  return h.digest('hex');
}

/** what a submission does about the server's gate code: nothing when it is this tree's; a warning at the events an
 * agent sends; a refusal at `pr` and `integrate` when the change touches the gate's code, whose verdict would otherwise
 * come from code other than the branch's. `server` null: a server from before CTK-033, which does not say */
export function codeCheck(o: { event: Event; server: string | null; mine: string; changesGate: boolean; dir?: string }): { warn?: string; refuse?: string } {
  if (o.server === o.mine) return {};
  const dir = o.dir ?? 'tools/gate';
  const theirs = o.server ? `gate code ${o.server.slice(0, 12)}` : 'gate code it does not name (a server started before CTK-033)';
  if ((o.event === 'pr' || o.event === 'integrate') && o.changesGate)
    return { refuse: `${o.event}: this branch changes ${dir} and the server runs other ${theirs}; this tree's is ${o.mine.slice(0, 12)}: npm run gate -- server down, then server up from this tree` };
  return { warn: `the server runs ${theirs}; this tree's ${dir} is ${o.mine.slice(0, 12)}: its scheduler and executors are not this tree's` };
}
