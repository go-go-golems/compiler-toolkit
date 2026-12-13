// server.ts — the scheduler as a process that outlives the ones who ask it: a unix socket, JSON lines.
//
//   node src/server.ts --socket PATH --config FILE     FILE's default export: LocalOptions (src/local.ts): this machine
//   node src/server.ts --socket PATH --state DIR --deploy deploy.json [--lock FILE]
//                                                      the deployment (deploy.ts: what `server up` wrote from the
//                                                      client's configuration): the server's host's executor started as
//                                                      a child, those of sshHosts over ssh, the others dialling in
//   … --http 127.0.0.1:8731                            also serve the dashboard (dash.ts), read-only, on a loopback
//                                                      address (`server up` passes it unless g.server's dashboard is false)
//   … --db FILE | --no-db                              the job database (db.ts, CTK-037); default: gate.db in --state
//
// A client writes one JSON object per line and gets one line back for each, with the same `re`:
//
//   {"re":1,"op":"submit","spec":{…RequestSpec}}   -> {"re":1,"id":"r7","notes":[…]}
//   {"re":2,"op":"wait","id":"r7"}                 -> {"re":2,"view":{…}}     when the request ends
//   {"re":3,"op":"status","id":"r7"}               -> {"re":3,"view":{…}}     now
//   {"re":4,"op":"explain","id":"r7"}              -> {"re":4,"lines":[…]}
//   {"re":5,"op":"cancel","id":"r7","by":{…},"force":false} -> {"re":5,"ok":true}   `by`: the caller's requester and
//                                                    worktree; a request of another requester and another worktree is
//                                                    refused unless `force` (CTK-033 §8.3); every cancel is logged
//   {"re":6,"op":"hosts"}                          -> {"re":6,"hosts":[…]}
//   {"re":7,"op":"ledger","id":"r7"}               -> {"re":7,"ledger":[…]}   every item and its outcome
//   {"re":8,"op":"records","id":"r7"}              -> {"re":8,"records":[…]}  per demand: lines and job ends
//   {"re":9,"op":"requests","filter":{…}}          -> {"re":9,"views":[…]}    the active requests, the last ended: of a
//                                                                             requester or worktree (types.ts RequestFilter), or everyone's
//   {"re":10,"op":"toolchains"}                    -> {"re":10,"toolchains":{"x64":{…},…}}  what the planner fingerprints
//   {"re":11,"op":"log","id":"r7","opts":{…}}      -> {"re":11,"parts":[…]}   failing items and their jobs' logs (remote.ts logOf)
//   {"re":12,"op":"code"}                          -> {"re":12,"code":"9f2c…"}  the gate code it runs (code.ts; null: not known)
//   {"re":13,"op":"job","id":"j7","by":{…}}       -> {"re":13,"request":"r3","requests":["r3","r5"]}  the requests that
//                                                    have the job's outcomes; `request`: the caller's own first, else the
//                                                    one it was made for (`gate log jN`, CTK-035)
//   {"re":14,"op":"estimate","id":"r7"}            -> {"re":14,"eta":{…}|null}  when it is expected to end
//                                                    (Scheduler.forecast, CTK-035); null: it is not active
//   {"re":15,"op":"db","sql":"SELECT …","limit":N} -> {"re":15,"columns":[…],"rows":[[…]…],"truncated":false}  a query
//                                                    of the job database (db.ts, CTK-037) on a read-only connection
//   {"re":16,"op":"db-snapshot"}                   -> {"re":16,"path":"…/gate.snapshot.db","bytes":N}  a consistent
//                                                    copy beside the database, for `db pull` to fetch
//
// A submission's answer carries its items once listed and its forecast: {"re":1,"id":"r7","notes":[…],"items":787,
// "eta":{…}} (CTK-035).
// A submitted request records the server's gate code (RequestSpec.serverCode), whatever the client sent.
//
// A host's executor dials in on the same socket: its first line is {"op":"host","name":"bling"}; from then on the
// connection carries its events in and the server's commands out (remote.ts).
//
// A client that goes away changes nothing: its requests run on, and anyone may wait for them later.

import { spawn } from 'node:child_process';
import { existsSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import type { Server as NetServer, Socket } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { query, snapshot } from './db.ts';
import { Local } from './local.ts';
import type { LocalOptions } from './local.ts';
import type { Dashboard, DashMeta, DashSource } from './dash.ts';
import type { Link } from './remote.ts';
import type { Scheduler } from './scheduler.ts';
import { listRequests } from './render.ts';
import type { ForecastResult, RequestFilter, RequestSpec, RequestView } from './types.ts';

interface Message {
  re?: number;
  op?: string;
  id?: string;
  name?: string;
  spec?: RequestSpec;
  opts?: Record<string, unknown>;
  filter?: RequestFilter;
  /** who cancels: the caller's requester name and worktree (a client from before CTK-033 §8.3 sends none) */
  by?: { requester: string; worktree: string };
  force?: boolean;
}

/** what the server serves: Local (one machine) or Remote (executors on hosts) */
export interface Backend {
  sched: Scheduler;
  submit(spec: RequestSpec): { id: string } | Promise<{ id: string; notes?: string[] }>;
  status(id: string): RequestView;
  report(id: string): Promise<RequestView>;
  cancel(id: string): void;
  close(): Promise<void>;
  records?(id: string): unknown;
  logOf?(id: string, o: Record<string, unknown>): Promise<unknown>;
  hostsView?(): unknown[];
  toolchains?(): unknown;
  /** the job database's file (db.ts), or null when nothing is recorded */
  readonly db?: { path: string; active: boolean } | null;
  attach?(name: string, link: Link): void;
  detach?(name: string, link: Link): void;
  event?(name: string, m: Record<string, unknown>): void;
}

export class Server {
  local: Backend;
  /** the gate code this server runs (code.ts gateCode): what every request it takes records (CTK-033 B4) */
  readonly code: string | null;
  private log: (l: string) => void;
  private path: string;
  private net: NetServer;
  private sockets = new Set<Socket>();

  constructor(local: Backend, path: string, o: { code?: string; log?: (l: string) => void } = {}) {
    this.local = local;
    this.code = o.code ?? null;
    this.log = o.log ?? (() => {});
    this.path = path;
    this.net = createServer(s => this.serve(s));
  }

  listen(): Promise<void> {
    if (existsSync(this.path)) rmSync(this.path);
    return new Promise((ok, fail) => this.net.once('error', fail).listen(this.path, () => ok()));
  }

  async close(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    await new Promise<void>(r => this.net.close(() => r()));
    await this.local.close();
  }

  /** a cancel, guarded (CTK-033 §8.3, the user's decision): a request of another requester and from another worktree
   * is refused unless `force`; one's own (by requester name, or sent from the same worktree under another) is cancelled
   * as before. A seatbelt against a mistaken id, not access control: the caller says who it is. Every cancel is logged,
   * refused or not, with who asked */
  private cancel(id: string, by: Message['by'], force: boolean): true {
    const v = this.local.sched.view(id); // throws `no request rN`
    const whose = `${v.requester}'s, from ${v.source ? `worktree ${v.source.worktree}` : 'a worktree it did not name'}`;
    const asker = by ? `${by.requester} (worktree ${by.worktree})` : 'a client that did not say who it is';
    const mine = !by || v.requester === by.requester || (!!v.source && v.source.worktree === by.worktree);
    if (!mine && !force) {
      this.log(`cancel ${id} by ${asker}: refused, the request is ${whose}`);
      throw new Error(`${id} is ${whose}, not yours (${by!.requester}, worktree ${by!.worktree}): npm run gate -- cancel ${id} --force cancels it anyway`);
    }
    this.local.cancel(id);
    this.log(`cancel ${id} by ${asker}${force ? ' with --force' : ''}: the request was ${whose}`);
    return true;
  }

  /** the request whose log a job id stands for (`gate log j7`, CTK-035): of the requests that have its outcomes, the
   * caller's own (by requester name, or sent from the same worktree), else the one it was made for, else the first */
  private jobRequest(job: string, by: Message['by']): { request: string; requests: string[] } {
    const sched = this.local.sched;
    const requests = sched.requestsOf(job);
    if (!requests.length) {
      const j = sched.jobs.get(job);
      if (!j) throw new Error(`no job ${job} (the server keeps a job two days after the requests that wait for it end)`);
      throw new Error(`${job} has no outcomes yet (${j.state}): its request is ${j.createdFor} (npm run gate -- explain ${j.createdFor})`);
    }
    const mine = by ? requests.find(id => {
      const v = sched.view(id);
      return v.requester === by.requester || v.source?.worktree === by.worktree;
    }) : undefined;
    return { request: mine ?? requests[0]!, requests };
  }

  /** a request just submitted: its items (listed by now) and when it is expected to end; a forecast that fails costs
   * the submission nothing */
  private expected(id: string): { items?: number; eta?: ForecastResult } {
    try {
      const sched = this.local.sched;
      const eta = sched.forecast(id, Date.now());
      return { items: sched.view(id).items.total, ...(eta ? { eta } : {}) };
    } catch (e) {
      this.log(`${id}: no forecast: ${(e as Error).message}`);
      return {};
    }
  }

  private serve(socket: Socket): void {
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('error', () => {}); // a client that vanished
    const say = (o: object): void => {
      if (!socket.destroyed) socket.write(`${JSON.stringify(o)}\n`);
    };
    let host: { name: string; link: Link } | null = null;
    // readline re-emits its input's errors on the interface: without a listener there, a client that closes while an
    // answer is being written (EPIPE) ends the server, as it did on 2026-12-09
    createInterface({ input: socket }).on('error', () => {}).on('line', line => {
      let m: Message;
      try {
        m = JSON.parse(line) as Message;
      } catch {
        if (!host) say({ error: 'not JSON' });
        return;
      }
      if (host) return this.local.event?.(host.name, m as Record<string, unknown>);
      const re = m.re;
      try {
        const sched = this.local.sched;
        if (m.op === 'host') {
          if (!this.local.attach) return say({ error: 'this server has no remote hosts' });
          const link: Link = { send: o => say(o), close: () => socket.destroy() };
          this.local.attach(m.name!, link);
          const me = { name: m.name!, link };
          host = me;
          socket.on('close', () => this.local.detach?.(me.name, me.link));
        } else if (m.op === 'submit') {
          const { serverCode: _, ...spec } = m.spec!;
          Promise.resolve(this.local.submit(this.code ? { ...spec, serverCode: this.code } : spec)).then(
            r => say({ re, id: r.id, notes: 'notes' in r ? (r.notes ?? []) : [], ...this.expected(r.id) }),
            e => say({ re, error: (e as Error).message }),
          );
        } else if (m.op === 'wait') this.local.report(m.id!).then(view => say({ re, view }), e => say({ re, error: (e as Error).message }));
        else if (m.op === 'status') say({ re, view: this.local.status(m.id!) });
        else if (m.op === 'explain') say({ re, lines: sched.explain(m.id!, Date.now()) });
        else if (m.op === 'cancel') say({ re, ok: this.cancel(m.id!, m.by, !!m.force) });
        else if (m.op === 'ledger') say({ re, ledger: sched.ledger(m.id!) });
        else if (m.op === 'toolchains') say({ re, toolchains: this.local.toolchains ? this.local.toolchains() : {} });
        else if (m.op === 'code') say({ re, code: this.code });
        else if (m.op === 'job') say({ re, ...this.jobRequest(m.id!, m.by) });
        else if (m.op === 'estimate') {
          sched.view(m.id!); // throws `no request rN`
          say({ re, eta: sched.forecast(m.id!, Date.now()) });
        }
        else if (m.op === 'records') say({ re, records: this.local.records ? this.local.records(m.id!) : null });
        else if (m.op === 'log') {
          if (!this.local.logOf) say({ re, error: 'this server reads no job logs (a local scheduler: its jobs log on this machine)' });
          else this.local.logOf(m.id!, m.opts ?? {}).then(parts => say({ re, parts }), e => say({ re, error: (e as Error).message }));
        }
        else if (m.op === 'db' || m.op === 'db-snapshot') {
          const db = this.local.db;
          if (!db?.active) say({ re, error: 'this server records no job database (started with --no-db, or its file could not be opened: see its log)' });
          else if (m.op === 'db') say({ re, ...query(db.path, String((m as { sql?: unknown }).sql ?? ''), [], Number((m as { limit?: unknown }).limit) || 10_000) });
          else {
            const to = join(dirname(db.path), 'gate.snapshot.db');
            snapshot(db.path, to);
            say({ re, path: to, bytes: statSync(to).size });
          }
        }
        else if (m.op === 'requests') say({ re, views: listRequests([...sched.requests.keys()].map(id => this.local.status(id)), m.filter ?? {}) });
        else if (m.op === 'hosts')
          say({ re, hosts: this.local.hostsView ? this.local.hostsView() : [...sched.hosts.values()].map(h => ({ name: h.spec.name, arch: h.spec.arch, cores: h.spec.cores, state: h.state, running: h.running.length, busy: sched.utilization(h.spec.name, Date.now()).share })) });
        else say({ re, error: `unknown op ${String(m.op)}` });
      } catch (e) {
        say({ re, error: (e as Error).message });
      }
    });
  }
}

/** a host's executor as a child process whose stdio is its link, started again if it exits: this machine's (`argv`
 * absent), or another's over ssh (`argv`: the ssh command, deploy.ts sshExecutor) */
export function childExecutor(backend: Backend, name: string, log: (l: string) => void, argv?: string[], deploy?: string): { stop(): void } {
  const hostd = join(dirname(fileURLToPath(import.meta.url)), 'hostd.ts');
  let stopped = false;
  let fails = 0;
  const run = (): void => {
    const started = Date.now();
    const child = argv ? spawn(argv[0]!, argv.slice(1), { stdio: ['pipe', 'pipe', 'inherit'] }) : spawn(process.execPath, [hostd, '--name', name, ...(deploy ? ['--deploy', deploy] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
    const link: Link = { send: o => void (child.stdin.writable && child.stdin.write(`${JSON.stringify(o)}\n`)), close: () => child.stdin.end() };
    child.stdin.on('error', () => {});
    backend.attach!(name, link);
    createInterface({ input: child.stdout }).on('error', () => {}).on('line', l => {
      try {
        backend.event!(name, JSON.parse(l) as Record<string, unknown>);
      } catch {
        log(`${name} executor: ${l}`);
      }
    });
    child.on('close', code => {
      backend.detach!(name, link);
      if (!stopped) {
        // an executor that keeps failing at once (a host that is down) is retried less and less often, up to 5 minutes
        fails = Date.now() - started < 60_000 ? fails + 1 : 0;
        const wait = Math.min(300_000, 5_000 * 2 ** Math.min(fails, 6));
        log(`${name} executor exited ${code}; starting it again in ${wait / 1000} s`);
        setTimeout(run, wait).unref();
      }
    });
    current = () => child.stdin.end();
  };
  let current = (): void => {};
  run();
  // stopping: the executor's input ends (it keeps its jobs for 30 s, for a new one to take over)
  return { stop: () => ((stopped = true), current()) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (name: string): string | undefined => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const arg = (name: string): string => {
    const v = opt(name);
    if (!v) throw new Error(`${name} needs a value (node src/server.ts --socket PATH (--config FILE | --state DIR --deploy FILE))`);
    return v;
  };
  const log = (l: string) => process.stderr.write(`${new Date().toISOString()} ${l}\n`);
  let backend: Backend;
  let source: DashSource;
  let meta: DashMeta = { name: 'gated', mode: 'live', pid: process.pid };
  const children: { stop(): void }[] = [];
  if (opt('--config')) {
    const config = ((await import(pathToFileURL(resolve(arg('--config'))).href)) as { default: LocalOptions }).default;
    const local = new Local(config);
    backend = local;
    source = { sched: local.sched };
  } else {
    if (opt('--lock')) {
      const { tryLockFile } = await import('../lock.ts');
      if (tryLockFile(resolve(arg('--lock'))) === null) {
        log(`another server holds ${arg('--lock')}: exiting`);
        process.exit(3);
      }
    }
    const { remoteHosts, sshExecutor } = await import('./deploy.ts');
    const { readDeploy } = await import('./hostd.ts');
    const { Remote } = await import('./remote.ts');
    const deploy = resolve(arg('--deploy'));
    const d = readDeploy(deploy);
    log(`deployment from config ${d.config}: the server on ${d.server.host}, hosts ${d.server.hosts.join(', ')}`);
    const db = process.argv.includes('--no-db') ? undefined : resolve(opt('--db') ?? join(arg('--state'), 'gate.db'));
    const remote = new Remote({ hosts: remoteHosts(d, d.server.hosts), state: resolve(arg('--state')), lister: d.server.host, log, ...(db ? { db } : {}) });
    backend = remote;
    source = remote;
    meta = { ...meta, name: `gated · ${d.server.host}`, config: d.config };
    children.push(childExecutor(backend, d.server.host, log, undefined, deploy));
    for (const h of d.server.sshHosts) children.push(childExecutor(backend, h, log, sshExecutor(d, h)));
  }
  // the code it runs, from the copy it runs from: `server up` copies nothing while a server runs, so this is also what
  // an executor it starts again later runs (CTK-033 B4)
  const { gateCode } = await import('./code.ts');
  const code = gateCode(dirname(dirname(fileURLToPath(import.meta.url))));
  const server = new Server(backend, arg('--socket'), { code, log });
  await server.listen();
  if (opt('--pidfile')) writeFileSync(resolve(arg('--pidfile')), `${process.pid}\n`);
  log(`gated: listening on ${arg('--socket')} (pid ${process.pid}, gate code ${code.slice(0, 12)})`);
  let dash: Dashboard | null = null;
  if (opt('--http')) {
    const { serveDashboard, parseListen } = await import('./dash.ts');
    try {
      dash = await serveDashboard(source, meta, { ...parseListen(arg('--http')), log });
    } catch (e) {
      // the scheduler matters more than its view: it runs on without one
      log(`the dashboard could not listen on ${arg('--http')}: ${(e as Error).message}`);
    }
  }
  for (const sig of ['SIGINT', 'SIGTERM'] as const)
    process.once(sig, () => {
      log(`${sig}: saving state and stopping`);
      for (const c of children) c.stop();
      void Promise.resolve(dash?.close())
        .then(() => server.close())
        .then(() => process.exit(0));
    });
}
