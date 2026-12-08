// deploy.ts — where gated runs, and how a client reaches it (CTK-029 design §4.4, §7 phase 4). The server is a user
// process on uu (no systemd, no sudo); clients reach it over ssh through a forwarded unix socket; uu's executor is the
// server's child, and bling's is started by the server over ssh (GATED.sshHosts: uu reaches bling with a key of its
// own, ~/.ssh/id_ed25519_gated, which bling accepts only from uu's address and with `restrict`: no forwarding, no
// pty; the executor needs neither, only stdin and stdout). `server attach HOST` joins a host's executor from a machine
// that reaches both, for a host the server cannot reach itself (not one of sshHosts: two executors of one host would
// take each other's place).
//
//   npm run gate -- server up             copy the server's code to uu and bling, start the server on uu unless it runs
//   npm run gate -- server down           stop it (SIGTERM: it saves its state first)
//   npm run gate -- server status         whether it runs, its log's last lines
//   npm run gate -- server attach HOST    run HOST's executor and join it to the server, until stopped (a host the
//                                         server does not start itself)
//
// What is where (HOST_ROOT is hosts.ts's root: ~/ctk-uu on uu, ~/ctk-arm64 on bling):
//   HOST_ROOT/gated/app/          tools/gate, tools/gated and the root package.json: the server's and executors' code
//   HOST_ROOT/gated/trees/<t>/    the trees clients uploaded (removed a day after their last job)
//   HOST_ROOT/gated/jobs/<id>/    each job's directory: job.json, items, results.jsonl, log, end.json (removed 3 days
//                                 after the server collected its end)
//   uu: ~/ctk-uu/gated/gated.sock the socket; server.pid, server.log, server.lock beside it
//   uu: ~/ctk-uu/gated/state/     scheduler.json (the scheduler's snapshot), lines/ (each job's item lines and end)
//
// A client's settings: CTK_GATED_SOCKET=PATH talks to a socket on this machine (on uu, or a test's server) instead
// of forwarding uu's.

import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { treeFiles } from '../../gate/cache.ts';
import { HOSTS } from '../../gate/hosts.ts';
import type { Host } from '../../gate/types.ts';
import { TIMING } from './scheduler.ts';
import type { RemoteHost } from './remote.ts';

export const GATED = {
  /** the host the server runs on */
  server: 'uu',
  /** the hosts it schedules on */
  hosts: ['uu', 'bling'],
  /** the hosts whose executors the server starts over ssh (the others but the server's own dial in: `server attach`) */
  sshHosts: ['bling'],
  /** the socket on the server's host, absolute (ssh's -L needs it so) */
  remoteSocket: process.env['CTK_GATED_REMOTE_SOCKET'] ?? '/home/manuel/ctk-uu/gated/gated.sock',
};

export const SSH = ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=4'];

/** a path under `~/` as ssh and rsync take it (relative to the home directory) */
const remote = (p: string): string => (p.startsWith('~/') ? p.slice(2) : p);

const host = (name: string): Host => {
  const h = HOSTS[name];
  if (!h?.ssh) throw new Error(`no remote host ${name} in tools/gate/hosts.ts (${Object.keys(HOSTS).filter(n => HOSTS[n]!.ssh).join(', ')})`);
  return h;
};

/** the command that runs HOST's executor over ssh, from the server's host: its stdio is the executor's link */
export function sshExecutor(name: string): string[] {
  const h = host(name);
  return [...SSH, h.ssh!, `cd ${remote(h.root)}/gated/app && exec ${h.node ?? 'node'} tools/gated/src/hostd.ts --name ${name}`];
}

/** the scheduler's view of hosts.ts's hosts */
export function remoteHosts(names: string[]): RemoteHost[] {
  return names.map(n => {
    const h = host(n);
    return {
      spec: {
        name: h.name,
        arch: h.arch,
        cores: h.cores.length,
        // the spec data is fetched on a host when a job needs it
        data: ['data:spec'],
        ...(h.timing ? { exclusive: { [TIMING]: 1 } } : {}),
        ...(h.quietCores !== undefined ? { quietCores: h.quietCores } : {}),
      },
      cpus: h.cores,
      ...(h.shared ? { shared: true } : {}),
    };
  });
}

// ---------------------------------------------------------------- reaching the server

/** a socket on this machine that reaches the server: CTK_GATED_SOCKET, or uu's forwarded by ssh */
export async function forward(): Promise<{ path: string; close(): void }> {
  const direct = process.env['CTK_GATED_SOCKET'];
  if (direct) return { path: direct, close: () => {} };
  const h = host(GATED.server);
  const path = join(tmpdir(), `ctk-gated-${process.pid}-${randomBytes(3).toString('hex')}.sock`);
  const ssh: ChildProcess = spawn(SSH[0]!, [...SSH.slice(1), '-N', '-o', 'ExitOnForwardFailure=yes', '-o', 'StreamLocalBindUnlink=yes', '-L', `${path}:${GATED.remoteSocket}`, h.ssh!], { stdio: ['ignore', 'ignore', 'pipe'] });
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

// ---------------------------------------------------------------- trees

/** copy the worktree's files (tracked and untracked, not ignored: the tree hash's files) to `<root>/gated/trees/<tree>/`
 * on each host, unless they are there; a file `.complete` marks a finished copy */
export async function upload(repo: string, tree: string, names: string[], log: (l: string) => void): Promise<void> {
  const files = treeFiles(repo);
  await Promise.all(
    names.map(async n => {
      const h = host(n);
      const dir = `${remote(h.root)}/gated/trees/${tree}`;
      if (!/^[0-9a-f]+$/.test(tree)) throw new Error(`not a tree name: ${tree}`);
      const t = Date.now();
      const done = spawnSync(SSH[0]!, [...SSH.slice(1), h.ssh!, `test -e ${dir}/.complete`], { encoding: 'utf8', timeout: 30_000 });
      if (done.status === 0) return log(`${n}: tree ${tree} is there`);
      if (done.status === 255) throw new Error(`${n} unreachable: ${(done.stderr ?? '').trim().split('\n').pop()}`);
      const r = await run(['rsync', '-a', '--mkpath', '--from0', '--files-from=-', '-e', SSH.join(' '), `${repo}/`, `${h.ssh}:${dir}/`], files.join('\0'));
      if (r.code !== 0) throw new Error(`the copy to ${n} failed (rsync exit ${r.code}): ${r.err.trim().split('\n').slice(-2).join(' / ')}`);
      const m = spawnSync(SSH[0]!, [...SSH.slice(1), h.ssh!, `touch ${dir}/.complete`], { encoding: 'utf8', timeout: 30_000 });
      if (m.status !== 0) throw new Error(`${n}: could not mark the tree complete: ${(m.stderr ?? '').trim()}`);
      log(`${n}: copied ${files.length} files of tree ${tree} in ${((Date.now() - t) / 1000).toFixed(1)} s`);
    }),
  );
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

const UU_DIR = '~/ctk-uu/gated';

/** `server up|down|status|attach HOST`; returns the exit code */
export async function serverCommand(args: string[], repo: string): Promise<number> {
  const say = (l: string) => process.stderr.write(`${l}\n`);
  const sv = host(GATED.server);
  const ssh = (cmd: string, timeout = 60_000) => spawnSync(SSH[0]!, [...SSH.slice(1), sv.ssh!, cmd], { encoding: 'utf8', timeout });
  const pid = () => {
    const r = ssh(`p=$(cat ${UU_DIR}/server.pid 2>/dev/null) && kill -0 "$p" 2>/dev/null && echo "$p"`);
    return r.stdout.trim() || null;
  };
  switch (args[0]) {
    case 'up': {
      for (const n of GATED.hosts) {
        const h = host(n);
        const r = await run(['rsync', '-a', '--delete', '--mkpath', '--exclude=node_modules/', '--exclude=out/', '--include=/package.json', '--include=/tools/', '--include=/tools/gate/***', '--include=/tools/gated/***', '--exclude=*', '-e', SSH.join(' '), `${repo}/`, `${h.ssh}:${remote(h.root)}/gated/app/`]);
        if (r.code !== 0) throw new Error(`copying the server's code to ${n} failed: ${r.err.trim()}`);
        say(`${n}: the code is in ${h.root}/gated/app`);
      }
      const running = pid();
      if (running) {
        say(`the server runs (pid ${running}); \`server down\` then \`server up\` to restart it with the new code`);
        return 0;
      }
      // one constant command line: no data crosses ssh in a shell string
      const r = ssh(
        `. ~/ctk-uu/env && cd ${UU_DIR}/app && (setsid nohup node tools/gated/src/server.ts --socket ${UU_DIR}/gated.sock --state ${UU_DIR}/state --hosts ${GATED.hosts.join(',')} --here ${GATED.server} --ssh-hosts ${GATED.sshHosts.join(',')} --lock ${UU_DIR}/server.lock --pidfile ${UU_DIR}/server.pid >> ${UU_DIR}/server.log 2>&1 < /dev/null &) && sleep 3 && tail -n 5 ${UU_DIR}/server.log`,
      );
      say(r.stdout.trim() || r.stderr.trim());
      const p = pid();
      say(p ? `the server runs on ${GATED.server} (pid ${p}); it starts the executors of ${GATED.sshHosts.join(', ')} over ssh` : 'the server did not start: see the log above');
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
      say(pid() ? `pid ${p} is still running` : `stopped the server (pid ${p}); its state is in ${UU_DIR}/state`);
      return 0;
    }
    case 'status': {
      const p = pid();
      const r = ssh(`tail -n 15 ${UU_DIR}/server.log 2>/dev/null`);
      say(`${p ? `the server runs on ${GATED.server} (pid ${p})` : 'the server is not running'}\n${r.stdout.trimEnd()}`);
      return p ? 0 : 1;
    }
    case 'attach':
      return attach(args[1] ?? '');
    default:
      say('server up | down | status | attach HOST');
      return 2;
  }
}

/** run HOST's executor over ssh and join its stdio to the server's socket, until either ends */
export async function attach(name: string): Promise<number> {
  const h = host(name);
  const fwd = await forward();
  const sock = connect(fwd.path);
  await new Promise<void>((ok, fail) => sock.once('connect', ok).once('error', fail));
  sock.write(`${JSON.stringify({ op: 'host', name })}\n`);
  if (GATED.sshHosts.includes(name)) throw new Error(`the server starts ${name}'s executor itself (GATED.sshHosts): a second one would take its place`);
  const [cmd, ...rest] = sshExecutor(name);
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
