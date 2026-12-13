// here.ts — a request run on this machine, in-process (`npm run gate -- EVENT --here`): for the laptop, or CI. The same
// planner, scheduler (remote.ts) and executor (hostd.ts, job.ts) as a request to the server; only the link between the
// scheduler and the executor is a function call instead of a socket, the tree is the worktree itself (no upload), and
// the scheduler's state lives in a temporary directory (no evidence outlives the run).
//
// The host is one of the configuration's hosts without ssh (`--host NAME`, default the first): its cores and root.
// Every job runs enforced where strace works here (in a copy of its declared inputs, outside the worktree); without
// strace a job runs in the worktree, unenforced, and the run says so. Only the demands of this machine's architecture
// run; the others are left out, and said so.

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../config.ts';
import { haveStrace } from '../enforce.ts';
import type { ToolVersions } from '../inputs.ts';
import type { Host } from '../types.ts';
import type { Client } from './client.ts';
import { Hostd } from './hostd.ts';
import { Remote } from './remote.ts';
import type { Link } from './remote.ts';
import { listRequests } from './render.ts';
import type { Arch } from './types.ts';

const expand = (p: string): string => (p === '~' ? homedir() : p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

export interface Here {
  client: Client;
  /** the scheduler's driver (what `--dashboard` serves) */
  remote: Remote;
  host: Host;
  enforced: boolean;
  close(): Promise<void>;
}

/** this machine as one of the configuration's hosts */
export function hereHost(config: Config, name?: string): Host {
  const local = Object.values(config.hosts).filter(h => !h.ssh);
  const h = name ? config.hosts[name] : local[0];
  if (!h) throw new Error(name ? `no host ${name} (${Object.keys(config.hosts).join(', ')})` : 'no host without ssh in the configuration (g.host): --here runs on one');
  if (h.ssh) throw new Error(`${h.name} is reached over ssh: --here runs on this machine`);
  const arch: Arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  if (h.arch !== arch) throw new Error(`${h.name} is ${h.arch}, this machine ${arch}`);
  // the data's directory: the host's, else the one this shell's jobs would use
  return { ...h, ...(h.thirdParty || !process.env['CTK_THIRD_PARTY'] ? {} : { thirdParty: process.env['CTK_THIRD_PARTY'] }) };
}

/** a scheduler and this machine's executor, joined in-process, for the worktree `repo` as tree `tree` */
export async function startHere(config: Config, repo: string, tree: string, o: { host?: string; log?: (l: string) => void } = {}): Promise<Here> {
  const host = hereHost(config, o.host);
  const root = expand(host.root);
  mkdirSync(join(root, 'gated'), { recursive: true });
  const state = mkdtempSync(join(root, 'gated', `here-${process.pid}-`));
  const enforced = haveStrace();
  // Persist logs but keep these jobs out of a recovering service's directory.
  const localJobs = 'gated/here-jobs';
  const remote = new Remote({
    localJobs,
    hosts: [{ spec: { name: host.name, arch: host.arch, cores: host.cores.length }, cpus: host.cores }],
    state,
    lister: host.name,
    enforce: enforced,
    lostAfterMs: 3_600_000,
    ...(o.log ? { log: o.log } : {}),
  });
  let d: Hostd | null = null;
  const link: Link = { send: m => setImmediate(() => d?.handle(m as Record<string, unknown>)), close: () => d?.stop() };
  d = new Hostd(host, m => setImmediate(() => remote.event(host.name, m as Record<string, unknown>)), { localJobs, trees: { [tree]: repo } });
  remote.attach(host.name, link);
  d.start();
  // its hello carries the toolchain: the fingerprints' toolchain part
  for (let i = 0; i < 200 && !remote.toolchains()[host.arch]; i++) await new Promise(r => setTimeout(r, 50));
  const client: Client = {
    submit: async spec => (await remote.submit(spec)).id,
    submitNoted: async spec => {
      const r = await remote.submit(spec);
      const eta = remote.sched.forecast(r.id, Date.now());
      return { ...r, items: remote.sched.view(r.id).items.total, ...(eta ? { eta } : {}) };
    },
    estimate: async id => remote.sched.forecast(id, Date.now()),
    ledger: async id => remote.sched.ledger(id),
    records: async id => remote.records(id),
    log: (id, o) => remote.logOf(id, o),
    requests: async filter => listRequests([...remote.sched.requests.keys()].map(id => remote.sched.view(id)), filter),
    // one process, one worktree: the request it was made for, or the first that has its outcomes
    job: async id => {
      const requests = remote.sched.requestsOf(id);
      if (!requests.length) throw new Error(`no job ${id} with outcomes in this run`);
      return { request: requests[0]!, requests };
    },
    wait: id => remote.report(id),
    status: async id => remote.sched.view(id),
    explain: async id => remote.sched.explain(id, Date.now()),
    // one process, one worktree: every request is this one's
    cancel: async id => remote.cancel(id),
    hosts: async () => remote.hostsView(),
    toolchains: async () => remote.toolchains() as Partial<Record<Arch, ToolVersions>>,
    // the scheduler and the executor are this process: this tree's code by construction, nothing to compare
    serverCode: async () => null,
    // a run on this machine keeps no job database (the server's does: db.ts)
    db: async () => {
      throw new Error('--here keeps no job database');
    },
    dbSnapshot: async () => {
      throw new Error('--here keeps no job database');
    },
    close: () => {},
  };
  return {
    client,
    remote,
    host,
    enforced,
    close: async () => {
      d?.stop();
      await remote.close();
      rmSync(state, { recursive: true, force: true });
    },
  };
}
