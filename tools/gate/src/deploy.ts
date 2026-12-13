// deploy.ts — where gated runs, and how a client reaches it (CTK-029 design §4.4, §7 phase 4), as the repository's
// configuration says (`g.server`, `g.host`: .gate.d/). The server is a user process on the server's host (no systemd,
// no sudo); clients reach it over ssh through a forwarded unix socket; the server's host's executor is the server's
// child, and the executors of `sshHosts` are started by the server over ssh (in this repository: bling, from uu, with a
// key of its own that bling accepts only from uu's address and with `restrict`: no forwarding, no pty; the executor
// needs neither, only stdin and stdout). `server attach HOST` joins a host's executor from a machine that reaches both,
// for a host the server cannot reach itself (not one of sshHosts: two executors of one host would take each other's
// place).
//
//   npm run gate -- server up             copy the gate and the deployment (deploy.json: the configuration's server and
//                                         hosts) to every host, start the server unless it runs
//   npm run gate -- server down           stop it (SIGTERM: it saves its state first)
//   npm run gate -- server status         whether it runs, its log's last lines
//   npm run gate -- server attach HOST    run HOST's executor and join it to the server, until stopped
//   npm run gate -- dashboard [--port N]  forward the server's dashboard (src/dash.ts) to this machine, print its
//                                         address, and keep the forward until interrupted
//
// What is where (ROOT is a host's root, `g.host`; DIR the server's `dir`, its host's ROOT/gated):
//   ROOT/gated/app/            the root package.json, the gate, and deploy.json: the server's and executors' code; they
//                              read their hosts from deploy.json, never from a .gate.d/
//   ROOT/gated/trees/<t>/      the trees clients uploaded (removed a day after their last job)
//   ROOT/gated/jobs/<id>/      each job's directory: job.json, items, results.jsonl, log, end.json (removed 3 days after
//                              the server collected its end)
//   DIR/gated.sock             the socket (the configuration's `socket`, absolute); server.pid, server.log, server.lock
//   DIR/state/                 scheduler.json (the scheduler's snapshot), lines/ (each job's item lines and end)
//
// A client's settings: CTK_GATED_SOCKET=PATH talks to a socket on this machine (on the server's host, or a test's
// server) instead of forwarding the server's.

import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { materialize } from '../cache.ts';
import type { Config } from '../config.ts';
import type { Host } from '../types.ts';
import { cpuList } from './usage.ts';
import type { Deployment } from './hostd.ts';
import { toolIn } from './catalogue.ts';
import type { RemoteHost } from './remote.ts';
import type { HostSpec } from './types.ts';

export const SSH = ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=4'];

/** a path under `~/` as ssh and rsync take it (relative to the home directory) */
const remote = (p: string): string => (p.startsWith('~/') ? p.slice(2) : p);

/** a path or a command word that may go into the one constant shell line of an ssh call */
const SAFE = /^[\w~./@:,-]+$/;
const safe = (s: string, what: string): string => {
  if (!SAFE.test(s)) throw new Error(`${what} ${JSON.stringify(s)} has characters the gate will not put on an ssh command line`);
  return s;
};

/** the deployment of a configuration: its server and the hosts it names */
export function deployment(c: Pick<Config, 'server' | 'hosts' | 'hash'>, tool: string): Deployment {
  if (!c.server) throw new Error('the configuration declares no server (g.server in .gate.d/): gated has nowhere to run');
  const names = [...new Set([c.server.host, ...c.server.hosts])];
  return { schema: 'ctk-gate-deploy/1', server: c.server, hosts: Object.fromEntries(names.map(n => [n, c.hosts[n]!])), config: c.hash, tool };
}

const host = (d: Deployment, name: string): Host => {
  const h = d.hosts[name];
  if (!h?.ssh) throw new Error(`no remote host ${name} in the deployment (${Object.keys(d.hosts).join(', ')})`);
  return h;
};

/** the command that runs HOST's executor over ssh, from the server's host: its stdio is the executor's link */
export function sshExecutor(d: Deployment, name: string): string[] {
  const h = host(d, name);
  return [...SSH, h.ssh!, `cd ${safe(remote(h.root), 'root')}/gated/app && exec ${safe(h.node ?? 'node', 'node')} ${safe(d.tool, 'path')}/src/hostd.ts --name ${safe(name, 'host')} --deploy deploy.json`];
}

/** a configuration host as the scheduler sees it: its cores' number, its timing CPUs and devices, its quiet cores */
export function hostSpec(h: Host): HostSpec {
  return {
    name: h.name,
    arch: h.arch,
    cores: h.cores.length,
    ...(h.cores.length && cpuList(h.cores[0]!).length > 1 ? { threadsPerCore: cpuList(h.cores[0]!).length } : {}),
    ...(h.exclusive ? { exclusive: { ...h.exclusive } } : {}),
    // its timing slots by L3 group (CTK-043): every group firm unless the configuration says how many are
    ...(h.timing ? { timing: { groups: h.timing.groups.map(g => [...g]), firm: h.timing.firm ?? h.timing.groups.length, holds: h.timing.holds ?? 0 } } : {}),
    ...(h.quietCores !== undefined ? { quietCores: h.quietCores } : {}),
  };
}

/** the scheduler's view of the deployment's hosts */
export function remoteHosts(d: Deployment, names: string[]): RemoteHost[] {
  return names.map(n => {
    const h = host(d, n);
    return { spec: hostSpec(h), cpus: h.cores, ...(h.shared ? { shared: true } : {}) };
  });
}

// ---------------------------------------------------------------- reaching the server

/** a socket on this machine that reaches the server: CTK_GATED_SOCKET, or the server's forwarded by ssh */
export async function forward(d: Deployment): Promise<{ path: string; close(): void }> {
  const direct = process.env['CTK_GATED_SOCKET'];
  if (direct) return { path: direct, close: () => {} };
  const h = host(d, d.server.host);
  const socket = process.env['CTK_GATED_REMOTE_SOCKET'] ?? d.server.socket;
  const path = join(tmpdir(), `ctk-gated-${process.pid}-${randomBytes(3).toString('hex')}.sock`);
  const ssh: ChildProcess = spawn(SSH[0]!, [...SSH.slice(1), '-N', '-o', 'ExitOnForwardFailure=yes', '-o', 'StreamLocalBindUnlink=yes', '-L', `${path}:${socket}`, h.ssh!], { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  ssh.stderr!.on('data', (d: Buffer) => (err += d.toString()));
  const close = () => {
    ssh.kill();
    rmSync(path, { force: true });
  };
  for (let i = 0; i < 150 && !existsSync(path); i++) {
    if (ssh.exitCode !== null) throw new Error(`ssh to ${h.ssh} failed (exit ${ssh.exitCode}): ${err.trim().split('\n').pop()}`);
    await new Promise(r => setTimeout(r, 100));
  }
  if (!existsSync(path)) {
    close();
    throw new Error(`no forwarded socket from ${h.ssh} after 15 s: ${err.trim()}`);
  }
  return { path, close };
}

/** the port of the server's dashboard on its host's loopback interface, or null when the configuration has none */
export function dashboardPort(d: Pick<Deployment, 'server'>): number | null {
  const o = d.server.dashboard;
  return o === false ? null : (o?.port ?? DASHBOARD_PORT);
}
export const DASHBOARD_PORT = 8731;

/** `gate dashboard [--port N]`: ssh -L from a local port (default the server's) to the dashboard, until interrupted */
export async function dashboardCommand(d: Deployment, args: string[]): Promise<number> {
  const say = (l: string) => process.stderr.write(`${l}\n`);
  const port = dashboardPort(d);
  if (port === null) {
    say("the configuration's server has no dashboard (g.server({ dashboard: false }))");
    return 1;
  }
  const i = args.indexOf('--port');
  const local = i >= 0 ? Number(args[i + 1]) : port;
  if (!Number.isInteger(local) || local <= 0 || local > 65535) throw new Error(`--port takes a port number, not ${args[i + 1]}`);
  if (process.env['CTK_GATED_SOCKET']) {
    // on the server's host: nothing to forward
    process.stdout.write(`http://127.0.0.1:${port}/\n`);
    return 0;
  }
  const h = host(d, d.server.host);
  const ssh = spawn(SSH[0]!, [...SSH.slice(1), '-N', '-o', 'ExitOnForwardFailure=yes', '-L', `127.0.0.1:${local}:127.0.0.1:${port}`, h.ssh!], { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  ssh.stderr.on('data', (b: Buffer) => (err += b.toString()));
  // the forward is up when the local port answers
  for (let k = 0; k < 150; k++) {
    if (ssh.exitCode !== null) {
      say(`ssh -L to ${h.ssh} failed (exit ${ssh.exitCode}): ${err.trim().split('\n').pop() ?? ''}`);
      return 1;
    }
    const up = await new Promise<boolean>(res => {
      const c = connect(local, '127.0.0.1');
      c.once('connect', () => (c.destroy(), res(true)));
      c.once('error', () => res(false));
    });
    if (up) break;
    await new Promise(r => setTimeout(r, 100));
  }
  process.stdout.write(`http://127.0.0.1:${local}/\n`);
  say(`the dashboard of the server on ${d.server.host}, forwarded through ssh; Ctrl-C ends the forward`);
  return new Promise(res => {
    const stop = (c: number) => {
      ssh.kill();
      res(c);
    };
    ssh.on('close', c => {
      say(`ssh ended (${c}): ${err.trim().split('\n').pop() ?? ''}`);
      res(1);
    });
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(sig, () => stop(0));
  });
}

// ---------------------------------------------------------------- trees

// Stage beside the destination, so only a complete directory is visible to Hostd.
// Concurrent publishers race on the rename, never on individual files.
export async function upload(d: Deployment, repo: string, hash: string, names: string[], log: (l: string) => void): Promise<void> {
  if (!/^[0-9a-f]+$/.test(hash)) throw new Error(`not a tree name: ${hash}`);
  const tree = hash.slice(0, 16);
  const tmp = mkdtempSync(join(tmpdir(), 'ctk-upload-'));
  let source: string | undefined;
  try {
    const transfers = await Promise.allSettled(names.map(async n => {
      const h = host(d, n);
      const dir = `${safe(remote(h.root), 'root')}/gated/trees/${tree}`;
      const ssh = (command: string) => spawnSync(SSH[0]!, [...SSH.slice(1), h.ssh!, command], { encoding: 'utf8', timeout: 30_000 });
      const done = ssh(`test -e ${dir}/.complete`);
      if (done.status === 0) return log(`${n}: tree ${tree} is there`);
      if (done.status !== 1) throw new Error(`${n} unreachable: ${done.error ?? done.stderr?.trim()}`);
      const t = Date.now();
      source ??= materialize(repo, hash, tmp);
      const stage = `${dir}.upload-${randomBytes(12).toString('hex')}`;
      let published = false;
      try {
        const r = await run(['rsync', '-a', '--mkpath', '-e', SSH.join(' '), `${source}/`, `${h.ssh}:${stage}/`]);
        if (r.code !== 0) throw new Error(`the copy to ${n} failed (rsync exit ${r.code}): ${r.err.trim().split('\n').slice(-2).join(' / ')}`);
        const result = ssh(`touch ${stage}/.complete && mv -T ${stage} ${dir}`);
        published = result.status === 0;
        if (!published && ssh(`test -e ${dir}/.complete`).status !== 0)
          throw new Error(`${n}: could not publish tree ${tree}: ${result.error ?? result.stderr?.trim()}`);
        log(`${n}: copied tree ${tree} in ${((Date.now() - t) / 1000).toFixed(1)} s`);
      } finally {
        if (!published) ssh(`rm -rf -- ${stage}`);
      }
    }));
    for (const result of transfers) if (result.status === 'rejected') throw result.reason;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function run(argv: string[], input?: string): Promise<{ code: number | null; err: string }> {
  return new Promise(res => {
    const c = spawn(argv[0]!, argv.slice(1), { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    c.stderr.on('data', (d: Buffer) => (err = (err + d.toString()).slice(-4000)));
    c.on('error', e => res({ code: null, err: e.message }));
    c.on('close', code => res({ code, err }));
    c.stdin.end(input ?? '');
  });
}

// ---------------------------------------------------------------- the server

/** how `server` reaches the hosts: ssh commands and rsync (a test passes its own) */
export interface ServerExec {
  ssh(target: string, cmd: string, timeout: number): { stdout: string; stderr: string; status: number | null };
  run(argv: string[], input?: string): Promise<{ code: number | null; err: string }>;
}

const EXEC: ServerExec = {
  ssh: (target, cmd, timeout) => spawnSync(SSH[0]!, [...SSH.slice(1), target, cmd], { encoding: 'utf8', timeout }),
  run,
};

/** `server up|down|status|attach HOST`, for the repository's configuration; returns the exit code */
export async function serverCommand(args: string[], config: Config, exec: ServerExec = EXEC, say: (l: string) => void = l => process.stderr.write(`${l}\n`)): Promise<number> {
  const tool = toolIn(config.root);
  const d = deployment(config, tool);
  const sv = host(d, d.server.host);
  // absolute on the server's host: its commands change directory into the app
  const rel = safe(remote(d.server.dir), 'the server\'s dir');
  const dir = rel.startsWith('/') ? rel : `"$HOME"/${rel}`;
  const ssh = (cmd: string, timeout = 60_000) => exec.ssh(sv.ssh!, cmd, timeout);
  const pid = () => {
    const r = ssh(`p=$(cat ${dir}/server.pid 2>/dev/null) && kill -0 "$p" 2>/dev/null && echo "$p"`);
    return r.stdout.trim() || null;
  };
  switch (args[0]) {
    case 'up': {
      // a running server keeps its code: copying now would leave gated/app newer than the server and the executors it
      // has running, and an executor it starts again later would run the copy (CTK-033 B4)
      const already = pid();
      if (already) {
        say(`the server runs (pid ${already}); server up copied nothing, so ${d.server.host}:${d.server.dir}/app is the code it runs (\`npm run gate -- server status\` names it). To run this tree's code: server down, then server up`);
        return 0;
      }
      // the app: the root package.json and the gate's directory, then deploy.json (the server's and hosts' view of the
      // configuration) beside them
      const parts = tool.split('/');
      const filter = [...parts.slice(0, -1).map((_, i) => `--include=/${parts.slice(0, i + 1).join('/')}/`), `--include=/${tool}/***`];
      const tmp = mkdtempSync(join(tmpdir(), 'ctk-gate-deploy-'));
      try {
        writeFileSync(join(tmp, 'deploy.json'), `${JSON.stringify(d, null, 1)}\n`);
        for (const n of [...new Set([d.server.host, ...d.server.hosts])]) {
          const h = host(d, n);
          const app = `${h.ssh}:${remote(h.root)}/gated/app/`;
          const r = await exec.run(['rsync', '-a', '--delete', '--mkpath', '--exclude=node_modules/', '--exclude=out/', '--exclude=/deploy.json', '--include=/package.json', ...filter, '--exclude=*', '-e', SSH.join(' '), `${config.root}/`, app]);
          if (r.code !== 0) throw new Error(`copying the server's code to ${n} failed: ${r.err.trim()}`);
          const c = await exec.run(['rsync', '-a', '-e', SSH.join(' '), join(tmp, 'deploy.json'), app]);
          if (c.code !== 0) throw new Error(`copying deploy.json to ${n} failed: ${c.err.trim()}`);
          say(`${n}: the code and deploy.json (config ${d.config}) are in ${h.root}/gated/app`);
        }
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
      // one constant command line: no data crosses ssh in a shell string (the hosts are in deploy.json)
      const env = sv.envFile ? `. ${safe(sv.envFile, 'env file')} && ` : '';
      const port = dashboardPort(d);
      const http = port === null ? '' : ` --http 127.0.0.1:${port}`;
      const r = ssh(
        `${env}cd ${dir}/app && (setsid nohup ${safe(sv.node ?? 'node', 'node')} ${safe(tool, 'path')}/src/server.ts --socket ${safe(d.server.socket, 'socket')} --state ${dir}/state --deploy deploy.json --lock ${dir}/server.lock --pidfile ${dir}/server.pid${http} >> ${dir}/server.log 2>&1 < /dev/null &) && sleep 3 && tail -n 5 ${dir}/server.log`,
      );
      say(r.stdout.trim() || r.stderr.trim());
      const p = pid();
      say(p ? `the server runs on ${d.server.host} (pid ${p}); it starts the executors of ${d.server.sshHosts.join(', ') || 'no other host'} over ssh${port === null ? '' : `; its dashboard: npm run gate -- dashboard`}` : 'the server did not start: see the log above');
      return p ? 0 : 1;
    }
    case 'down': {
      const p = pid();
      if (!p) {
        say('the server is not running');
        return 0;
      }
      ssh(`kill -TERM ${Number(p)}`);
      for (let i = 0; i < 20 && pid(); i++) await new Promise(r => setTimeout(r, 500));
      say(pid() ? `pid ${p} is still running` : `stopped the server (pid ${p}); its state is in ${d.server.dir}/state`);
      return 0;
    }
    case 'status': {
      const p = pid();
      // the line the server wrote when it started names its gate code (CTK-033 B4); then the log's end
      const started = p ? ssh(`grep -h 'gated: listening' ${dir}/server.log 2>/dev/null | tail -n 1`).stdout.trim() : '';
      const r = ssh(`tail -n 15 ${dir}/server.log 2>/dev/null`);
      say(`${p ? `the server runs on ${d.server.host} (pid ${p})${started ? `, since: ${started}` : ''}` : 'the server is not running'}\n${r.stdout.trimEnd()}`);
      return p ? 0 : 1;
    }
    case 'attach':
      return attach(d, args[1] ?? '');
    default:
      say('server up | down | status | attach HOST');
      return 2;
  }
}

/** run HOST's executor over ssh and join its stdio to the server's socket, until either ends */
export async function attach(d: Deployment, name: string): Promise<number> {
  host(d, name);
  if (d.server.sshHosts.includes(name)) throw new Error(`the server starts ${name}'s executor itself (sshHosts): a second one would take its place`);
  const fwd = await forward(d);
  const sock = connect(fwd.path);
  await new Promise<void>((ok, fail) => sock.once('connect', ok).once('error', fail));
  sock.write(`${JSON.stringify({ op: 'host', name })}\n`);
  const [cmd, ...rest] = sshExecutor(d, name);
  const child = spawn(cmd!, rest, { stdio: ['pipe', 'pipe', 'inherit'] });
  child.stdout!.pipe(sock);
  sock.pipe(child.stdin!);
  process.stderr.write(`${name}: executor attached to the server (ssh pid ${child.pid})\n`);
  const code = await new Promise<number>(res => {
    let done = false;
    const end = (why: string, c: number) => {
      if (done) return;
      done = true;
      process.stderr.write(`${name}: ${why}\n`);
      child.stdin!.end();
      child.kill(); // the executor sees its input end and keeps its jobs for 30 s, for a new one to take over
      sock.end();
      res(c);
    };
    child.on('close', c => end(`the executor's ssh ended (${c})`, 1));
    sock.on('close', () => end('the server closed the connection', 1));
    sock.on('error', e => end(`the connection failed: ${e.message}`, 1));
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(sig, () => end(`stopped (${sig})`, 0));
  });
  fwd.close();
  return code;
}
