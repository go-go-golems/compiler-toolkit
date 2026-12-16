// cli.ts — `npm run gate -- EVENT …`: the client of gated (CTK-029 design §7 phase 4, §9). It loads the repository's
// configuration (.gate.d/, load.ts) and prints the files it loaded; plans with the planner (the configuration's event
// table) with the hosts' toolchains from the server (so that the demands' fingerprints are comparable across trees: the
// server reuses passes by them); uploads the worktree to the hosts that will run it; submits to the server, each
// demand carrying its suite as the configuration resolved it (the executors never read a .gate.d/); and waits for the
// verdict, which it judges with the configuration's suites (verdict.ts): the request's own tree's, since the client
// submits the worktree it runs in. A request is judged by the suites it was submitted with (each demand carries its
// suite), so `wait`, `status` and `ledger` agree from any checkout; `wait --as-configured` judges by this checkout's
// instead (CTK-033 B3).
//
//   npm run gate -- test|checkpoint|pr|integrate|sweep|campaign [options]
//     --base REV --changed f,g --engines a,b --parts r,s --campaigned r,s --seeds N    as for `plan`
//     --suites p,q     only these suites of the plan (names, prefixes up to a slash, or globs); one named exactly
//                      runs even when it is on request only (a slow engine's): the planner takes it (plan.ts)
//     --also p,q       these suites too, by exact name, required, beside what the event takes (not at pr, integrate)
//     --arch A         only the demands of this architecture (x64, arm64): a narrowed plan, recorded in the request
//                      and its verdict ("narrowed to x64"); not at pr, integrate (CTK-044)
//     --here [--host NAME]  run it on this machine, in-process (the same scheduler and executor; a host without ssh)
//     --dashboard [--dashboard-port N]  with --here: serve the dashboard of the run (src/dash.ts) on 127.0.0.1:N
//                      (default 8731) while it runs
//     --detach         submit, print the request ids, return; `wait` picks them up
//     --dry-run        print the plan and where the tree would go, and stop
//     --requester W    who asks (default: this worktree's directory); --task T (default: the branch)
//     --no-supersede   keep this requester's active request of the same task and event (by default a new one ends it)
//     --json FILE      the views, the verdicts and the ledgers as JSON
//   npm run gate -- timing --label L [--out DIR] [--arch x64] -- ARGS…
//                    a timed run (the configuration's timing family, g.timing) on a reserved CPU, kept quiet (§6.4);
//                    its results come back to DIR (default: the family's `results.to`)
//   npm run gate -- wait ID… [--json FILE] [--as-configured]   the verdict of requests submitted earlier (judged by the
//                                   expectations they were submitted with; --as-configured: by this checkout's)
//   npm run gate -- status [ID] [--all]   this worktree's active requests and last ended ones (--all: everyone's), or one
//   npm run gate -- status --head   what is proven about this tree: the requests on it by event, and what the next event lacks
//   npm run gate -- explain ID      why a request's jobs are not running
//   npm run gate -- ledger ID       a request's items that did not pass, failures first, each with its job, and the counts
//   npm run gate -- log ID [SUITE[@ARCH]] [--tail N] [--item ITEM] [--job J]
//                                   why its items failed: each failing job's items with their errors, and the end of
//                                   its log, read on its host by the server (no ssh); ID may be a job's (`log j1226`:
//                                   the log of that job, in the request the server says has its outcomes)
//   npm run gate -- cancel ID… [--force]   another requester's request from another worktree needs --force
//   npm run gate -- hosts           each host: its cores, what it may use now and why, its load, its jobs
//   npm run gate -- db "SELECT …" | report [--since 24h] | pull [FILE] | schema   [--file FILE]
//                                   the job database (db.ts, CTK-037): every request, job, wait, item and sample;
//                                   the server's, or a local copy with --file (db-cli.ts, docs/db.md)
//   npm run gate -- server up|down|status|attach HOST      the deployment (deploy.ts)
//   npm run gate -- dashboard [--port N]   the server's dashboard, forwarded to http://127.0.0.1:N/ (docs/dashboard.md)
//   npm run gate -- link FILE…|DIR, unlink [NAME…], config   the configuration (config-cmd.ts)

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { changedFiles } from '../select.ts';
import { isGit, treeInfo } from '../cache.ts';
import type { Config } from '../config.ts';
import { CONFIG_DIR, describeConfig, findRoot, link, loadConfig, unlink } from '../load.ts';
import { EVENTS } from '../types.ts';
import type { Event, Suite } from '../types.ts';
import { catalogueOf, toolIn } from './catalogue.ts';
import { reader } from '../inputs.ts';
import { connect } from './client.ts';
import type { Client } from './client.ts';
import { DASHBOARD_PORT, dashboardCommand, deployment, forward, serverCommand, SSH, upload } from './deploy.ts';
import type { Deployment } from './hostd.ts';
import { startHere } from './here.ts';
import { planTree } from './plan.ts';
import type { TreePlanOptions } from './plan.ts';
import type { DemandRecords } from './evidence.ts';
import type { LogPart } from './remote.ts';
import { codeCheck, gateCode, isGateCode } from './code.ts';
import { copyOver, dbCommand } from './db-cli.ts';
import { etaText, narrowed, notRun, render, sourceLine } from './render.ts';
import type { Allowed } from './render.ts';
import type { Arch, ForecastResult, LedgerLine, RequestSource, RequestSpec, RequestView } from './types.ts';
import { judgeRequest, renderVerdict, unreportedText } from './verdict.ts';
import type { DemandVerdict } from './verdict.ts';

const log = (l: string) => process.stderr.write(`${l}\n`);
const clock = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`;

export async function main(argv: string[]): Promise<number> {
  const cmd = argv[0] ?? '';
  // the configuration's own commands: link and unlink work on a .gate.d/ that does not load (a link gone stale)
  if (cmd === 'link' || cmd === 'unlink') return configLinks(cmd, argv.slice(1));
  const config = await loadConfig(findRoot());
  if (cmd === 'config') return showConfig(config, argv.slice(1));
  for (const l of describeConfig(config)) log(l);
  if (cmd === 'server') return serverCommand(argv.slice(1), config);
  if (cmd === 'dashboard') return dashboardCommand(deployment(config, toolIn(config.root)), argv.slice(1));
  if (cmd === 'db') return db(config, argv.slice(1));
  if ((EVENTS as readonly string[]).includes(cmd)) return submitEvent(config, cmd as Event, argv.slice(1));
  if (!['wait', 'status', 'explain', 'ledger', 'log', 'cancel', 'hosts'].includes(cmd)) {
    log(`gate: ${cmd ? `unknown command ${cmd}` : 'a command'}: plan, ${EVENTS.join(', ')}, wait, status, explain, ledger, log, cancel, hosts, db, server, dashboard, link, unlink, config`);
    return 2;
  }
  // the arguments first: an option the command does not take exits 2 before the server is asked (CTK-033 C5)
  const a = serverArgs(cmd, argv.slice(1));
  const d = deployment(config, toolIn(config.root));
  const fwd = await forward(d);
  const c = await connect(fwd.path);
  const suites = config.suites;
  try {
    const ids = a.ids;
    switch (cmd) {
      case 'wait':
        return await waitFor(c, ids, config, { json: a.json, asConfigured: a.asConfigured });
      case 'status': {
        // what is proven about this tree (CTK-035)
        if (a.head) {
          process.stdout.write(`${(await headStatus(c, config)).join('\n')}\n`);
          return 0;
        }
        // without ids: this worktree's requests (its default requester name, or sent from here under another), unless
        // --all (CTK-033 C8)
        const mine = { requester: basename(config.root), worktree: config.root };
        const views = ids.length ? await Promise.all(ids.map(id => c.status(id))) : await c.requests(a.all ? undefined : mine);
        for (const v of views) {
          const recs = v.progress ? [] : (await c.records(v.id)) ?? [];
          const judged = judgeRequest(recs, suites, rootsOf(config));
          const lines = statusLines(v, judged);
          if (v.state === 'done') {
            const how = judgedNote(config, v, judged.by, false);
            if (how) lines.push(how);
          }
          if (v.source) lines.push(`  from ${sourceLine(v.source)}`);
          if (v.serverCode) {
            const mine = gateCode(join(config.root, toolIn(config.root)));
            lines.push(`  gate code ${v.serverCode.slice(0, 12)} (the server's)${v.serverCode === mine ? '' : `; this checkout's tools/gate is ${mine.slice(0, 12)}`}`);
          }
          process.stdout.write(`${lines.join('\n')}\n`);
        }
        if (!views.length) process.stdout.write(ids.length || a.all ? 'no requests\n' : `no requests of ${mine.requester} or from this worktree (npm run gate -- status --all: everyone's)\n`);
        return 0;
      }
      case 'explain':
        for (const id of ids) process.stdout.write(`${id}:\n  ${(await c.explain(id)).join('\n  ') || 'nothing to wait for'}\n`);
        return 0;
      case 'ledger':
        for (const id of ids) {
          const recs = await c.records(id);
          const judged = recs ? judgeRequest(recs, suites, rootsOf(config)).demands : [];
          process.stdout.write(`${id}:\n${ledgerLines(await c.ledger(id), judged, 50, id).join('\n')}\n`);
        }
        return 0;
      case 'log': {
        const o = a.log!;
        // a job id stands for its request's log of that job (CTK-035): the server says which request has its outcomes
        if (JOB_ID.test(o.id)) {
          const job = o.id;
          let found: { request: string; requests: string[] };
          try {
            found = await c.job(job, { requester: basename(config.root), worktree: config.root });
          } catch (e) {
            if (/unknown op job/.test((e as Error).message)) throw new Error(`${job} is a job id, and this server does not look jobs up: npm run gate -- log REQUEST --job ${job} (the ledger of the request names its jobs)`);
            throw e;
          }
          const others = found.requests.filter(x => x !== found.request);
          process.stdout.write(`${job} is a job of ${found.request}${others.length ? ` (its outcomes are also ${others.join(', ')}'s)` : ''}: npm run gate -- log ${found.request} --job ${job}\n`);
          o.id = found.request;
          o.opts.job = job;
        }
        const recs = await c.records(o.id);
        const judged = recs ? judgeRequest(recs, suites, rootsOf(config)).demands : [];
        // a demand or a job named: shown in full, even when its suite allows its failures
        process.stdout.write(`${logLines(o.id, await c.log(o.id, o.opts), judged, rootsOf(config), !!(o.opts.suite || o.opts.job)).join('\n')}\n`);
        return 0;
      }
      case 'cancel':
        // who asks, so the server can refuse another requester's request from another worktree (CTK-033 §8.3)
        for (const id of ids) await c.cancel(id, { by: { requester: basename(config.root), worktree: config.root }, ...(a.force ? { force: true } : {}) });
        return 0;
      case 'hosts':
        process.stdout.write(`${hostLines((await c.hosts()) as HostView[]).join('\n')}\n`);
        return 0;
    }
    return 2;
  } finally {
    c.close();
    fwd.close();
  }
}

/** `gate db …` (db-cli.ts, CTK-037): the job database, the server's or a local file's (`--file`) */
async function db(config: Config, args: string[]): Promise<number> {
  if (args.includes('--file')) return dbCommand(args, {});
  const d = deployment(config, toolIn(config.root));
  const fwd = await forward(d);
  const c = await connect(fwd.path);
  try {
    const target = d.hosts[d.server.host]?.ssh;
    return await dbCommand(args, {
      server: {
        ask: sql => c.db(sql),
        snapshot: () => c.dbSnapshot(),
        copy: (remote, local) => {
          if (!target) throw new Error(`db pull: the server's host ${d.server.host} has no ssh address in the configuration`);
          copyOver(SSH, target, remote, local);
        },
      },
    });
  } finally {
    c.close();
    fwd.close();
  }
}

/** `gate link FILE…|DIR`, `gate unlink [NAME…]`: a worktree's own configuration files (load.ts) */
function configLinks(cmd: 'link' | 'unlink', args: string[]): number {
  const root = findRoot();
  if (cmd === 'link') {
    if (!args.length) {
      log(`gate link FILE…|DIR: link a worktree's NN-name.{js,ts,mjs,mts} files (a directory: its gate/ files) into ${CONFIG_DIR}/ as .local`);
      return 2;
    }
    for (const m of link(root, args)) log(`${CONFIG_DIR}/${m.name} -> ${m.target}${m.already ? ' (linked already)' : ''}`);
  } else {
    const gone = unlink(root, args);
    log(gone.length ? `removed ${gone.map(n => `${CONFIG_DIR}/${n}`).join(', ')}` : `no .local links in ${CONFIG_DIR}/`);
  }
  return 0;
}

/** `gate config [--json]`: what the configuration is, and which file declared what */
function showConfig(c: Config, args: string[]): number {
  const kinds = ['suite', 'campaign', 'timing', 'proposal', 'host', 'fetch', 'event', 'join', 'inputRule'];
  const byFile = new Map<string, string[]>();
  for (const [key, o] of c.origin) {
    const [kind] = key.split(':');
    if (!kinds.includes(kind!)) continue;
    for (const f of o.files) byFile.set(f, [...(byFile.get(f) ?? []), key]);
  }
  if (args.includes('--json')) {
    process.stdout.write(
      `${JSON.stringify(
        {
          root: c.root,
          hash: c.hash,
          localHash: c.localHash,
          files: c.files.map(({ text: _, ...f }) => ({ ...f, declares: byFile.get(f.name) ?? [] })),
          ignored: c.ignored,
          suites: c.suites.map(s => s.name),
          campaigns: c.campaigns.map(x => x.name),
          timings: c.timings.map(x => x.name),
          proposals: c.proposals.map(x => x.name),
          hosts: Object.keys(c.hosts),
          events: Object.keys(c.events),
          joins: c.joins.map(j => ({ event: j.event, suites: j.take.suites, when: j.take.when, strength: j.take.strength, file: j.file })),
          inputRules: c.inputRules,
          onRequest: c.onRequest,
          inert: c.inert,
          server: c.server,
          pins: c.pins,
        },
        null,
        1,
      )}\n`,
    );
    return 0;
  }
  const out = [`${CONFIG_DIR}/ of ${c.root} (config ${c.hash.slice(0, 12)}${c.localHash ? `, .local ${c.localHash.slice(0, 12)}` : ''}):`];
  for (const f of c.files) {
    const keys = byFile.get(f.name) ?? [];
    const count = new Map<string, number>();
    for (const k of keys) count.set(k.split(':')[0]!, (count.get(k.split(':')[0]!) ?? 0) + 1);
    const what = [...count].map(([k, n]) => `${n} ${k}${n === 1 ? '' : 's'}`).join(', ');
    out.push(`  ${f.name}${f.local ? ` -> ${f.target} (this worktree's own)` : ''}: ${what || 'pins, settings'}`);
  }
  for (const i of c.ignored) out.push(`  not loaded: ${i}`);
  out.push(
    `  ${c.suites.length} suites, ${c.campaigns.length} campaigns, ${c.timings.length} timing families, ${c.proposals.length} proposals; hosts ${Object.keys(c.hosts).join(', ')}; events ${Object.keys(c.events).join(', ')}${c.joins.length ? ` (${c.joins.length} row${c.joins.length === 1 ? '' : 's'} joined: ${c.joins.map(j => `${j.event} ${j.take.suites.join(',')} by ${j.file}`).join('; ')})` : ''}`,
    `  on request: ${c.onRequest.join(', ') || 'none'}; inert: ${c.inert.join(', ') || 'none'}; server: ${c.server ? `${c.server.host} (hosts ${c.server.hosts.join(', ')})` : 'none'}; data pins: ${Object.keys(c.pins).length}`,
  );
  process.stdout.write(`${out.join('\n')}\n`);
  return 0;
}

async function submitEvent(config: Config, event: Event, argv: string[]): Promise<number> {
  const list = (v: string | undefined) => (v ?? '').split(',').filter(Boolean);
  const dash = argv.indexOf('--');
  const extra = dash >= 0 ? argv.slice(dash + 1) : [];
  const args = dash >= 0 ? argv.slice(0, dash) : argv;
  const repo = config.root;
  const o: TreePlanOptions = { event, config };
  let detach = false;
  let dry = false;
  let here = false;
  let dashboard: number | null = null;
  let hostName: string | undefined;
  let json: string | undefined;
  let label: string | undefined;
  let out: string | undefined;
  let keep = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const v = () => {
      const x = args[++i];
      if (x === undefined) throw new Error(`${a} needs a value`);
      return x;
    };
    if (a === '--base') o.base = v();
    else if (a === '--changed') o.changed = list(v());
    else if (a === '--engines') o.engines = list(v());
    else if (a === '--parts') o.parts = list(v());
    else if (a === '--campaigned') o.campaigned = list(v());
    else if (a === '--seeds') o.seeds = Number(v());
    else if (a === '--arch') o.arch = v() as Arch;
    else if (a === '--requester') o.requester = v();
    else if (a === '--task') o.task = v();
    else if (a === '--suites') o.suites = list(v());
    else if (a === '--also') o.also = list(v());
    else if (a === '--detach') detach = true;
    else if (a === '--no-supersede') keep = true;
    else if (a === '--dry-run') dry = true;
    else if (a === '--here') here = true;
    else if (a === '--dashboard') dashboard ??= DASHBOARD_PORT;
    else if (a === '--dashboard-port') dashboard = Number(v());
    else if (a === '--host') hostName = v();
    else if (a === '--json') json = resolve(v());
    else if (a === '--label') label = v();
    else if (a === '--out') out = resolve(v());
    else throw new Error(`unknown argument ${a}`);
  }
  if (dashboard !== null && !here) throw new Error("--dashboard serves a --here run's dashboard; the server's: npm run gate -- dashboard");
  if (dashboard !== null && !(Number.isInteger(dashboard) && dashboard >= 0 && dashboard < 65536)) throw new Error('--dashboard-port takes a port number');
  if (!isGit(repo)) throw new Error('gated needs a git worktree: the tree it uploads is its hash');
  const info = treeInfo(repo);
  const tree = info.hash.slice(0, 16);
  o.requester ??= basename(repo);
  o.task ??= branch(repo) ?? 'worktree';
  if (here) {
    // this machine, in-process: its own toolchain and environment are the fingerprints'
    const h = await startHere(config, repo, tree, { ...(hostName ? { host: hostName } : {}) });
    let dash: { close(): Promise<void> } | null = null;
    try {
      // inside the try: a dashboard that cannot listen (its port taken) still stops the executor and its state
      if (dashboard !== null) {
        const { serveDashboard } = await import('./dash.ts');
        dash = await serveDashboard(h.remote, { name: `gate --here · ${h.host.name}`, mode: 'here', pid: process.pid, config: config.hash.slice(0, 12) }, { port: dashboard, log });
      }
      o.toolchains = await h.client.toolchains();
      o.env = { [h.host.arch]: [h.host.env] };
      log(`here: ${h.host.name}, ${h.host.cores.length} cores; ${h.enforced ? 'every job enforced (strace)' : 'no strace here: jobs run in the worktree, not enforced'}`);
      return await submitPlanned(event, o, { c: h.client, info, tree, detach: false, dry, json, label, out, extra, keep, here: h.host.arch });
    } finally {
      await dash?.close();
      await h.close();
    }
  }
  // the server first: its hosts' toolchains are the fingerprints' toolchain part (a dry run plans without them)
  const d = deployment(config, toolIn(repo));
  const fwd = dry ? null : await forward(d);
  const c = fwd ? await connect(fwd.path) : null;
  try {
    if (c) o.toolchains = await c.toolchains();
    const code = c ? { server: await c.serverCode(), mine: gateCode(join(repo, toolIn(repo))), dir: toolIn(repo) } : undefined;
    return await submitPlanned(event, o, { c, d, info, tree, detach, dry, json, label, out, extra, keep, ...(code ? { code } : {}) });
  } finally {
    c?.close();
    fwd?.close();
  }
}

export function executableRequests(requests: RequestSpec[], event: Event): RequestSpec[] {
  const executable = requests.map(r => ({ ...r, demands: r.demands.filter(dm => {
    if (dm.suite || dm.params?.['argv']) return true;
    if (dm.strength !== 'diagnostic') throw new Error(`${dm.family}: no runner configured for ${dm.strength} work`);
    return false;
  }) })).filter(r => r.demands.length);
  if (event === 'campaign' && requests.length && !executable.length) throw new Error('campaign: no configured runner for the selected campaigns');
  return executable;
}

async function submitPlanned(
  event: Event,
  o: TreePlanOptions,
  a: { c: Client | null; d?: Deployment; info: ReturnType<typeof treeInfo>; tree: string; detach: boolean; dry: boolean; json: string | undefined; label: string | undefined; out: string | undefined; extra: string[]; keep?: boolean; here?: Arch; code?: { server: string | null; mine: string; dir: string } },
): Promise<number> {
  const { c, d, info, tree, detach, dry, json, label, extra } = a;
  const config = o.config;
  const pl = planTree({ ...o, snapshot: info });
  const notes: string[] = [...pl.notes];
  // the server's code against this tree's (CTK-033 B4): a pr that changes the gate is refused unless its own code runs
  if (a.code) {
    const dir = `${a.code.dir}/`;
    const changesGate = pl.change.affected.files.some(f => f.startsWith(dir) && isGateCode(f.slice(dir.length)));
    const check = codeCheck({ event, server: a.code.server, mine: a.code.mine, changesGate, dir: a.code.dir });
    if (check.refuse) throw new Error(check.refuse);
    if (check.warn) notes.push(check.warn);
  }
  const known = Object.keys(o.toolchains ?? {});
  if (!dry) notes.push(known.length ? `fingerprints with the toolchains of ${known.join(', ')} (from ${a.here ? 'this machine' : "the server's executors"})` : "no host's toolchain is known: every fingerprint ends in `?`, and evidence is reused on this tree only");
  const stamp = { hash: config.hash, files: config.files.map(f => ({ name: f.name, local: f.local, sha256: f.sha256 })) };
  // where it comes from (CTK-033 B5): the server knows the tree by its hash only
  const source: RequestSource = { head: info.head, dirty: info.dirty, branch: branch(config.root), worktree: config.root };
  // what it narrowed or added (CTK-035, CTK-044): `status --head` does not count a request sent with --suites or --arch
  // as its event's plan. A timed run's --arch is its architecture, not a narrowing
  const arch = o.arch && event !== 'timing' ? o.arch : undefined;
  const selection = { changed: o.changed, suites: o.suites, also: o.also, arch };
  let requests: RequestSpec[] = pl.requests.map(r => ({ ...r, tree, config: stamp, source, selection, ...(a.keep ? { supersede: false } : {}) }));
  const timing = catalogueOf(config).timings()[0];
  if (event === 'timing') {
    if (!label || !/^[\w.-]+$/.test(label)) throw new Error('timing needs --label NAME (letters, digits, . _ -): it names the results');
    const commit = `${info.head}${info.dirty ? '+' : ''}`;
    const t = timing!.timing!;
    // {label}, {commit}, {tree} in every command, `{args}` the arguments after `--`; `{item}` is the job's (job.ts)
    const argvOf = (a: string[]) => a.flatMap(x => (x === '{args}' ? extra : [x.replaceAll('{label}', label).replaceAll('{commit}', commit).replaceAll('{tree}', tree.slice(0, 16))]));
    // CTK-043: the items are what the family's lister says for these arguments, in this worktree
    const items = t.list ? timingItems(config.root, argvOf(t.list)) : undefined;
    if (items) log(`timing ${label}: ${items.length} items: ${items.slice(0, 8).join(', ')}${items.length > 8 ? `, and ${items.length - 8} more` : ''}`);
    const params = (argv: string[]) => ({ argv: JSON.stringify(argvOf(argv)), label, commit });
    requests = requests.map(r => ({
      ...r,
      task: `timing/${label}`,
      demands: r.demands.map(dm => (dm.family === timing!.name ? { ...dm, ...(items ? { items } : {}), params: params(t.argv) } : dm.family === `${timing!.name}:build` && t.build ? { ...dm, params: params(t.build.argv) } : dm)),
    }));
  }
  // Only diagnostic previews can be left out. A required demand is never silently dropped.
  requests = executableRequests(requests, event);
  if (a.here) {
    const away = requests.flatMap(r => r.demands.filter(dm => dm.arch !== a.here));
    if (away.length) notes.push(`--here runs ${a.here} only: ${away.length} demands of other architectures left out (${[...new Set(away.map(dm => dm.suite ?? dm.family))].slice(0, 5).join(', ')}${away.length > 5 ? ', …' : ''})`);
    requests = requests.map(r => ({ ...r, demands: r.demands.filter(dm => dm.arch === a.here) })).filter(r => r.demands.length);
  }
  const archs = new Set(requests.flatMap(r => r.demands.map(dm => dm.arch)));
  const hosts = d ? [d.server.host, ...d.server.hosts.filter(h => h !== d.server.host && archs.has(d.hosts[h]!.arch) && d.hosts[h]!.arch !== d.hosts[d.server.host]!.arch)] : [];
  for (const r of requests) {
    const items = r.demands.reduce((n, dm) => n + dm.items.length, 0);
    log(`${r.event} ${r.task} for ${r.requester} on tree ${tree}${info.dirty ? ` (HEAD ${info.head} + changes)` : ` (HEAD ${info.head})`}: ${r.demands.length} demands, ${items} items before listing${r.weight ? `, weight ${r.weight}` : ''}`);
    for (const dm of r.demands) log(`  ${dm.strength.padEnd(12)}${(dm.suite ?? dm.family).padEnd(36)}${dm.arch}`);
  }
  for (const n of notes) log(`  ${n}`);
  if (!requests.length) {
    log('nothing to submit');
    return 0;
  }
  if (dry || !c) {
    log(a.here ? `would run ${requests.length} request(s) here` : `would upload the tree to ${hosts.join(', ')} and submit ${requests.length} request(s) to the server on ${d?.server.host}`);
    return 0;
  }
  if (d) await upload(d, o.config.root, info.hash, hosts, log);
  const ids = await submitAll(c, event, requests, (r, s) => log(`${submittedLine(s.id, r, s)}${s.notes.length ? `\n  ${s.notes.join('\n  ')}` : ''}`));
  if (detach) {
    process.stdout.write(`${ids.join(' ')}\n`);
    log(`npm run gate -- wait ${ids.join(' ')}   (explain ID: why one waits)`);
    return 0;
  }
  const code = await waitFor(c, ids, config, { json });
  const results = timing?.timing?.results;
  if (event === 'timing' && label && results && d) {
    const h = d.hosts[d.server.host]!;
    const to = a.out ?? join(config.root, results.to);
    mkdirSync(to, { recursive: true });
    const r = spawnSync('rsync', ['-a', '-e', SSH.join(' '), ...results.files.map(f => `${h.ssh}:${results.dir}/${f.replaceAll('{label}', label)}`), `${to}/`], { encoding: 'utf8' });
    log(r.status === 0 ? `results: ${to}/${results.files.map(f => f.replaceAll('{label}', label)).join(', ')}` : `the results could not be fetched: ${r.stderr.trim()}`);
  }
  return code;
}

/** a timing request's items (CTK-043): the lines its family's lister prints, run in the worktree */
export function timingItems(root: string, argv: string[]): string[] {
  const r = spawnSync(argv[0]!, argv.slice(1), { cwd: root, encoding: 'utf8' });
  if (r.error || r.status !== 0) throw new Error(`timing: the items could not be listed (${argv.join(' ')}): ${r.error?.message ?? (r.stderr.trim().split('\n').pop() || `exit ${r.status}`)}`);
  const items = [...new Set(r.stdout.split('\n').map(l => l.trim()).filter(Boolean))];
  if (!items.length) throw new Error(`timing: the lister (${argv.join(' ')}) printed no items`);
  return items;
}

/** one command's requests, submitted in order, each with its submission (RequestSpec.submission): the command's event,
 * how many requests it sends, and the first one's id. The command passes only when every one passes (`waitFor`), and
 * `status --head` proves its event on the same terms */
export async function submitAll(c: Pick<Client, 'submitNoted'>, event: Event, requests: RequestSpec[], each: (r: RequestSpec, s: Awaited<ReturnType<Client['submitNoted']>>) => void = () => {}): Promise<string[]> {
  const ids: string[] = [];
  for (const r of requests) {
    const spec: RequestSpec = { ...r, submission: { event, size: requests.length, ...(ids[0] ? { first: ids[0] } : {}) } };
    const s = await c.submitNoted(spec);
    ids.push(s.id);
    each(spec, s);
  }
  return ids;
}

/** how a request of another tree was judged (CTK-033 B3): by the expectations it was submitted with, or by this
 * checkout's configuration (`--as-configured`, or a request from before B3 that carries no suites). Nothing when the
 * request ran this checkout's tree */
function judgedNote(config: Pick<Config, 'root'>, v: RequestView, by: 'submitted' | 'configured' | 'mixed', asConfigured: boolean): string | null {
  let mine: string;
  try {
    mine = treeInfo(config.root).hash.slice(0, 16);
  } catch {
    return null;
  }
  if (v.tree === mine && by === 'submitted') return null;
  const theirs = `the request ran tree ${v.tree}${v.config ? ` with config ${v.config.slice(0, 12)}` : ''}`;
  if (by === 'submitted') return `  (judged by the expectations it was submitted with${v.config ? `, config ${v.config.slice(0, 12)}` : ''}; this checkout is tree ${mine})`;
  if (asConfigured) return `  (judged by this checkout's configuration, as --as-configured asks, tree ${mine}; ${theirs})`;
  return `  (judged with this checkout's configuration, tree ${mine}: ${by === 'mixed' ? 'some of its demands carry' : 'it carries'} no suites of its own (submitted before CTK-033 B3); ${theirs})`;
}

function branch(repo: string): string | null {
  try {
    const b = execFileSync('git', ['-C', repo, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return b && b !== 'HEAD' ? b : null;
  } catch {
    return null;
  }
}

/** wait for requests, then judge each with this tree's configuration's suites; 0 when every one passed */
/** each host's root, by name: where a job's directory is (`<root>/gated/jobs/…`) */
const rootsOf = (config: Pick<Config, 'hosts'>): Record<string, string> => Object.fromEntries(Object.values(config.hosts).map(h => [h.name, h.root]));

export async function waitFor(c: Client, ids: string[], config: Pick<Config, 'suites' | 'root' | 'hosts'>, o: { json?: string | undefined; asConfigured?: boolean } = {}): Promise<number> {
  const t0 = Date.now();
  const seen = new Set<string>();
  let finished = false;
  async function update(id: string, initial = false): Promise<void> {
    const v = await c.status(id).catch(() => null);
    if (!v || v.state !== 'active' || finished) return;
    for (const line of findingLines(v, seen)) log(line);
    if (initial) return;
    const eta = await c.estimate(id).catch(() => null);
    if (!finished) log(progressLine(Date.now() - t0, v, eta));
  }
  // A client attaching after a failure should see it immediately.
  for (const id of ids) void update(id, true);
  const tick = setInterval(() => {
    for (const id of ids) void update(id);
  }, 60_000);
  let views: RequestView[];
  try {
    views = await Promise.all(ids.map(id => c.wait(id)));
  } finally {
    finished = true;
    clearInterval(tick);
  }
  let ok = true;
  const dump: unknown[] = [];
  for (const v of views) {
    const recs = (await c.records(v.id)) ?? [];
    const ledger = await c.ledger(v.id);
    const judged = judgeRequest(recs, config.suites, rootsOf(config), { asConfigured: !!o.asConfigured });
    const pass = v.state === 'done' && judged.ok;
    ok &&= pass;
    process.stdout.write(`${verdictLines(v, judged.demands, ledger, v.state === 'done' ? judgedNote(config, v, judged.by, !!o.asConfigured) : null).join('\n')}\n`);
    for (const d of recs) for (const j of d.jobs) if (j.neighbours) process.stdout.write(`${neighbourLines(j.id, j.neighbours).join('\n')}\n`);
    dump.push({ view: v, verdicts: judged.demands.map(x => ({ suite: x.d.suite ?? x.d.family, arch: x.d.arch, hosts: x.hosts, ok: x.ok, records: x.records, verdicts: x.verdicts, missing: x.missing, deferred: x.deferred, jobs: x.d.jobs })), ledger });
  }
  if (o.json) writeFileSync(o.json, `${JSON.stringify(dump, null, 1)}\n`);
  return ok ? 0 : 1;
}

// ------------------------------------------------------------------ status --head (CTK-035, design-doc/01 §7)

/** one request on this tree, as `status --head` shows it: how its client judged it (a request that ended `done`), when it
 * is expected to end (an active one), and whether its tree is this one but for the configuration's inert directories */
export interface HeadEntry {
  v: RequestView;
  judged?: { ok: boolean; demands: DemandVerdict[] };
  eta?: ForecastResult | null;
  /** its tree differs from this one only in these inert directories (`ttmp/`) */
  differs?: string;
  /** why the configuration it was planned with is not this checkout's (`its configuration differs: …`): it is listed,
   * and proves nothing. Absent: the same configuration */
  configNote?: string;
  /** why it cannot stand for its submission: a request from a client that recorded none, of an event that plans
   * campaigns (its campaigns are not known). It is listed, and proves nothing */
  submissionNote?: string;
  /** sent by this worktree (its requester name, or from it under another) */
  mine: boolean;
}

/** the events `missing:` climbs, in this order, of those the configuration declares */
const LADDER = ['test', 'checkpoint', 'pr'] as const;

/** a step of the ladder: an event the configuration declares, and who sends it (its `sentBy`) */
export interface Rung {
  event: string;
  sentBy: string;
}

/** the configuration's ladder: test, checkpoint, pr, those it declares */
export const ladderOf = (events: Partial<Record<string, { sentBy: string }>>): Rung[] => LADDER.filter(e => events[e]).map(e => ({ event: e, sentBy: events[e]!.sentBy }));
const EVENT_ORDER = ['test', 'checkpoint', 'pr', 'integrate', 'timing', 'sweep', 'campaign'];

const ago = (ms: number): string => {
  const min = Math.floor(ms / 60_000);
  return min < 1 ? 'under a minute ago' : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min ago`;
};

/** `status --head`'s text: the tree, each request on it by event (newest first), what is proven, and what is missing:
 * the next event up the configuration's ladder (test, checkpoint, pr; those it declares) */
export function headLines(tree: { hash: string; head: string; dirty: boolean; branch: string | null }, entries: HeadEntry[], now: number, ladder: Rung[]): string[] {
  const out = [`tree ${tree.hash}: HEAD ${tree.head}${tree.dirty ? ' with changes' : ''}, on ${tree.branch ?? 'a detached HEAD'}`];
  const rank = (e: string) => (EVENT_ORDER.includes(e) ? EVENT_ORDER.indexOf(e) : EVENT_ORDER.length);
  const sorted = [...entries].sort((a, b) => rank(a.v.event) - rank(b.v.event) || b.v.submittedAt - a.v.submittedAt);
  const passed = (e: HeadEntry) => e.v.state === 'done' && !!e.judged?.ok;
  // evidence rests on fingerprints, and the configuration is part of every one: another configuration proves nothing
  const proves = (e: HeadEntry) => passed(e) && whole(e) && !e.configNote && !e.submissionNote;
  const whole = (e: HeadEntry) => !narrowed(e.v.selection);
  const bad = (e: HeadEntry) => {
    const b = (e.judged?.demands ?? []).filter(x => !x.ok && x.d.strength !== 'diagnostic').map(x => `${x.d.suite ?? x.d.family} @${x.d.arch}`);
    return b.length ? `${b.slice(0, 3).join(', ')}${b.length > 3 ? `, and ${b.length - 3} more` : ''}` : '';
  };
  // one command's requests (RequestSpec.submission): a pr and the campaigns its change reaches. The command passes only
  // when every one passes, and so its event is proven only then (design-doc/01 §7e)
  const keyOf = (e: HeadEntry) => e.v.submission?.first ?? e.v.id;
  const groups = new Map<string, HeadEntry[]>();
  for (const e of sorted) groups.set(keyOf(e), [...(groups.get(keyOf(e)) ?? []), e]);
  for (const [k, g] of groups) groups.set(k, g.sort((a, b) => a.v.submittedAt - b.v.submittedAt));
  const eventOf = (g: HeadEntry[]) => g[0]!.v.submission?.event ?? g[0]!.v.event;
  const sizeOf = (g: HeadEntry[]) => g[0]!.v.submission?.size ?? 1;
  const leadOf = (g: HeadEntry[]) => g.find(x => x.v.id === keyOf(x)) ?? g[0]!;
  const ids = (g: HeadEntry[]) => g.map(x => x.v.id).join(', ');
  const stateOf = (x: HeadEntry) => (x.v.state === 'active' ? ': running' : x.v.state === 'done' ? (passed(x) ? '' : ': failed') : `: ${x.v.state}`);
  for (const e of sorted) {
    const v = e.v;
    const took = v.finishedAt !== null ? `after ${clock(v.finishedAt - v.submittedAt)}, ${v.items.total} items; ${ago(now - v.finishedAt)}` : '';
    let word: string;
    let what: string;
    if (v.state === 'active') {
      word = 'RUNNING';
      what = `${v.items.total - v.items.pending} of ${v.items.total} items have an outcome${e.eta ? `; ${etaText(e.eta, ' more')}` : ''}`;
    } else if (v.state === 'superseded' || v.state === 'cancelled') {
      word = v.state.toUpperCase();
      const ran = v.items.cached + v.items.shared + v.items.run;
      what = `${v.state === 'superseded' && v.supersededBy ? `by ${v.supersededBy}; ` : ''}${v.finishedAt !== null ? ago(now - v.finishedAt) : ''}: ${ran} of ${v.items.total} items run`;
    } else {
      word = passed(e) ? 'PASS' : 'FAIL';
      what = `${took}${bad(e) ? `: ${bad(e)}` : ''}`;
    }
    const g = groups.get(keyOf(e))!;
    const lead = leadOf(g) === e;
    const notes = [
      ...(v.submission && !v.submission.first && v.submission.event !== v.event ? [`sent as ${v.submission.event}`] : []),
      ...(lead ? g.filter(x => x !== e).map(x => `with ${x.v.event} ${x.v.id}${stateOf(x)}`) : []),
      ...(lead && g.length < sizeOf(g) ? [`${sizeOf(g) - g.length} of its requests not found`] : []),
      ...(!lead && v.submission?.first ? [`sent with ${v.submission.event} ${v.submission.first}`] : []),
      ...(e.submissionNote ? [e.submissionNote] : []),
      ...(!whole(e) ? [`${narrowed(v.selection)}: not the event's whole plan`] : []),
      ...(e.differs ? [`its tree differs only in ${e.differs}`] : []),
      ...(e.configNote ? [e.configNote] : []),
      ...(!e.mine ? [`sent by ${v.requester}`] : []),
    ];
    out.push(`  ${v.event.padEnd(11)} ${word.padEnd(11)} ${v.id.padEnd(6)} ${what}${notes.length ? ` (${notes.join('; ')})` : ''}`);
  }
  if (!entries.length) out.push('  no request ran this tree (the server keeps requests two days after they end)');
  // proven: each event whose newest complete submission counts in every request (in the order of events)
  const newest = (g: HeadEntry[]) => Math.max(...g.map(x => x.v.submittedAt));
  const ordered = [...groups.values()].sort((a, b) => rank(eventOf(a)) - rank(eventOf(b)) || newest(b) - newest(a));
  const proof = new Map<string, HeadEntry[]>();
  for (const g of ordered) if (g.length >= sizeOf(g) && g.every(proves) && !proof.has(eventOf(g))) proof.set(eventOf(g), g);
  out.push(`proven on this tree: ${proof.size ? [...proof].map(([ev, g]) => `${ev} (${ids(g)})`).join(', ') : 'nothing'}`);
  // missing: the event above the highest one of the ladder proven, and who sends it
  if (!ladder.length) return out;
  const top = Math.max(-1, ...ladder.map((r, i) => (proof.has(r.event) ? i : -1)));
  if (top === ladder.length - 1) out.push(`missing: nothing: ${ladder[top]!.event} passed on this tree (${ids(proof.get(ladder[top]!.event)!)})`);
  else {
    const next = ladder[top + 1]!;
    const its = ordered.filter(g => eventOf(g) === next.event);
    // the newest submission still running; else what the newest one failed in
    const running = its.find(g => g.some(x => x.v.state === 'active'))?.filter(x => x.v.state === 'active');
    const failed = running ? [] : (its[0] ?? []).filter(x => x.v.state === 'done' && !passed(x));
    const how = running
      ? `${ids(running)} ${running.length > 1 ? 'are' : 'is'} running: npm run gate -- wait ${running.map(x => x.v.id).join(' ')}`
      : `${failed.map(x => `${x.v.event} ${x.v.id} failed${bad(x) ? `: ${bad(x)}` : ''}; `).join('')}npm run gate -- ${next.event}`;
    out.push(`missing: no passing ${next.event} on this tree (${how}; sent by ${next.sentBy})`);
  }
  return out;
}

/** Neighbouring evidence can count only when all differences are inert and no family declares one of them. */
function inertOnly(repo: string, a: string, b: string, inert: string[], readers: ((path: string) => boolean)[]): string | null {
  if (!inert.length) return null;
  try {
    const files = changedFiles(repo, a, b);
    if (!files.length || !files.every(f => inert.some(d => f.startsWith(d)))) return null;
    if (files.some(f => readers.some(includes => includes(f)))) return null;
    return inert.filter(d => files.some(f => f.startsWith(d))).join(', ');
  } catch {
    return null;
  }
}

/** `status --head`: the requests on this worktree's tree (HEAD and its changes), anyone's, and this worktree's on a tree
 * that differs from it only in inert directories; each judged as `status` judges it */
async function headStatus(c: Client, config: Config): Promise<string[]> {
  const info = treeInfo(config.root);
  const tree = info.hash.slice(0, 16);
  const me = { requester: basename(config.root), worktree: config.root };
  // a server from before CTK-035 ignores the filters it does not know: filter here too
  const exact = (await c.requests({ tree })).filter(v => v.tree === tree);
  const others = (await c.requests({ ...me, every: true })).filter(v => v.tree !== tree && !exact.some(x => x.id === v.id));
  const near = new Map<string, string | null>();
  const readers = catalogueOf(config).families.map(f => reader(f.inputs));
  for (const v of others) if (!near.has(v.tree)) near.set(v.tree, inertOnly(config.root, v.tree, info.hash, config.inert, readers));
  const entries: HeadEntry[] = [];
  for (const v of [...exact, ...others.filter(v => near.get(v.tree))]) {
    const judged = v.state === 'done' ? judgeRequest((await c.records(v.id)) ?? [], config.suites, rootsOf(config)) : undefined;
    const eta = v.state === 'active' ? await c.estimate(v.id) : null;
    const differs = near.get(v.tree);
    // the configuration it was planned with: a `.local` script is git-ignored and may live in an inert directory, so
    // neither an equal tree nor an inert-only difference says the configuration is the same (design-doc/01 §7.3a)
    const configNote = v.config === undefined ? 'its configuration is not recorded' : v.config === config.hash ? undefined : `its configuration differs: config ${v.config.slice(0, 12)}, this checkout's ${config.hash.slice(0, 12)}`;
    // a request from a client that recorded no submission stands alone only for an event that plans no campaigns
    const submissionNote = v.submission || (config.events[v.event]?.campaigns ?? 'none') === 'none' ? undefined : 'its submission is not recorded: its campaigns are not known';
    entries.push({ v, ...(judged ? { judged } : {}), eta, ...(differs ? { differs } : {}), ...(configNote ? { configNote } : {}), ...(submissionNote ? { submissionNote } : {}), mine: v.requester === me.requester || v.source?.worktree === me.worktree });
  }
  return headLines({ hash: tree, head: info.head, dirty: info.dirty, branch: branch(config.root) }, entries, Date.now(), ladderOf(config.events));
}

/** the line after a submission: its id, event and task, and once the server says so, its items and when it is expected
 * to end (CTK-035): `submitted r1150: test ctk-032/f: 787 items, expected about 4 min (measured times)` */
export function submittedLine(id: string, r: Pick<RequestSpec, 'event' | 'task'>, s: { items?: number; eta?: ForecastResult }): string {
  const more = [s.items !== undefined ? `${s.items} items` : '', s.eta ? ('blocked' in s.eta ? etaText(s.eta) : `expected ${etaText(s.eta)}`) : ''].filter(Boolean);
  return `submitted ${id}: ${r.event} ${r.task}${more.length ? `: ${more.join(', ')}` : ''}`;
}

/** `wait`'s line each minute: the items that have an outcome, and the time it is expected to take still (CTK-035) */
function activity(v: RequestView): string {
  const p = v.progress;
  return p ? `${p.running} ${p.running === 1 ? 'job' : 'jobs'} running, ${p.queued} queued, ${p.observed} provisional item ${p.observed === 1 ? 'report' : 'reports'} in running jobs` : '';
}

export function findingLines(v: RequestView, seen: Set<string>): string[] {
  const lines: string[] = [];
  for (const f of v.progress?.findings ?? []) {
    const key = `${v.id}:${f.demand}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`  ${v.id} still active. ${f.suite}@${f.arch} failed by submitted rules. ${f.reason}`,
      `  npm run gate -- log ${v.id} ${f.suite}@${f.arch}`);
  }
  return lines;
}

export function progressLine(elapsedMs: number, v: RequestView, eta: ForecastResult | null): string {
  return `[${clock(elapsedMs)}] ${v.id}: ${v.items.total - v.items.pending} of ${v.items.total} items have an outcome${v.progress ? `; ${activity(v)}` : ''}${eta ? `; ${etaText(eta, ' more')}` : ''}`;
}

/** `status`'s lines for one request: render's, with the word of a request that ended `done` judged by its suites, as
 * wait judges it (known failures pass by their counts; the scheduler's verdict is per item). A superseded or cancelled
 * request is neither a pass nor a fail: render's word stands, never FAIL (CTK-035) */
export function statusLines(v: RequestView, judged: { ok: boolean; demands: DemandVerdict[] }): string[] {
  const allowed = v.progress ? new Map(v.progress.allowed.map(key => [key, null])) : allowedOf(judged.demands, v.state === 'active');
  const lines = render(v, { allowed });
  if (v.progress) lines.push(`  ${activity(v)}`, ...findingLines(v, new Set()));
  if (v.state === 'done') {
    const word = judged.ok ? 'PASS' : 'FAIL';
    if (!lines[0]!.startsWith(word)) {
      lines[0] = lines[0]!.replace(/^\S+/, word);
      lines.push(`  (by its suites' expectations; the scheduler's item verdict is ${v.verdict})`);
    }
  }
  return lines;
}

/** what `wait` prints for a request that ended: its verdict line, how it was judged, its demands, the ledger (at `pr`,
 * `integrate`, or when it failed) and where to read why. A superseded or cancelled request is neither a pass nor a fail
 * (CTK-035): its word, its counts when it ended, the request whose verdict stands for it, and what failed before it
 * ended, if anything did */
export function verdictLines(v: RequestView, judged: DemandVerdict[], ledger: LedgerLine[], how: string | null): string[] {
  const out: string[] = [];
  const took = v.finishedAt !== null ? clock(v.finishedAt - v.submittedAt) : '?';
  const counts = `${v.items.total} items, ${v.items.run} run, ${v.items.shared} shared, ${v.items.cached} already proven${v.items.deferred ? `, ${v.items.deferred} deferred (budget)` : ''}`;
  if (v.state === 'superseded' || v.state === 'cancelled') {
    const never = notRun(v);
    out.push(`${v.state === 'superseded' ? `SUPERSEDED${v.supersededBy ? ` by ${v.supersededBy}` : ''}` : 'CANCELLED'}  ${v.event} ${v.task} (${v.id}) on tree ${v.tree} after ${took}: ${counts}${never ? `, ${never} not run` : ''}`);
    if (v.supersededBy) out.push(`  its verdict is ${v.supersededBy}'s: npm run gate -- wait ${v.supersededBy}`);
    // what failed before it ended is a finding all the same: the ledger of what has an outcome
    if (v.failures.length) out.push('  before it ended:', ...ledgerLines(ledger.filter(l => l.via), judged, 20, v.id));
    return out;
  }
  const pass = v.state === 'done' && judged.every(x => x.ok || x.d.strength === 'diagnostic');
  out.push(`${pass ? 'PASS' : 'FAIL'}  ${v.event} ${v.task} (${v.id}) on tree ${v.tree} after ${took}: ${counts}`);
  const part = narrowed(v.selection);
  if (part) out.push(`  ${part}: part of ${v.event}'s plan`);
  if (how) out.push(how);
  out.push(...renderVerdict(judged));
  if (v.event === 'pr' || v.event === 'integrate' || !pass) out.push(...ledgerLines(ledger, judged, pass ? 0 : 20, v.id));
  // where to read why: each failing demand's jobs' logs, through the server
  for (const x of judged) if (!x.ok && x.d.strength !== 'diagnostic') out.push(`  log: npm run gate -- log ${v.id} ${x.d.suite ?? x.d.family}@${x.d.arch}`);
  return out;
}

/** the demands whose suites allow failures, for `status` (render.ts Allowed): once judged to pass, the line that stands
 * for their failures (`N known failures (allowed; P passed, at least M required)`); while the request runs, null (its
 * failures are marked allowed). A demand judged to fail is left out: its failures are failures (CTK-033 C3) */
export function allowedOf(judged: DemandVerdict[], active: boolean): Allowed {
  const out: Allowed = new Map();
  for (const x of judged) {
    if (!x.suite?.failuresAllowed) continue;
    const key = `${x.d.family}|${x.d.variant}|${x.d.arch}`;
    if (active) out.set(key, null);
    else if (x.ok) {
      const failed = x.records.reduce((n, r) => n + r.failed, 0);
      const passed = x.records.reduce((n, r) => n + r.passed, 0);
      const min = Object.values(x.suite.expect).reduce((n, e) => n + (typeof e.min === 'number' ? e.min : (e.min[x.d.arch as Arch] ?? 0)), 0);
      out.set(key, `${failed} known failures (allowed; ${passed} passed, at least ${min} required)`);
    }
  }
  return out;
}

/** the order the ledger lists what did not pass: root causes first (failures, item by item; then each job that did not
 * report, one line), then what could not run for other reasons, then the consequences (`not-run`: work after a job that
 * did not pass, a superseded request's items), then what has no outcome yet (CTK-035) */
const LEDGER_ORDER: Record<string, number> = { fail: 0, flaky: 0, timeout: 0, unreported: 1, error: 2, 'not-run': 3, pending: 4, deferred: 4 };
const rankOf = (outcome: string): number => LEDGER_ORDER[outcome] ?? 2;

/** a request's ledger in a few lines: the required items by outcome, known failures apart, and those that did not pass,
 * root causes first. A failure is a line of its own, with the job that gave it (`gate log ID --job J` shows its log);
 * a job that ended without reporting its items is one line with how it ended and the first error line of its output
 * (CTK-035); other items that share a demand, job, outcome and note are one line with their count. `max` counts lines */
export function ledgerLines(ledger: LedgerLine[], judged: DemandVerdict[], max: number, id = 'ID'): string[] {
  const allowed = new Set(judged.filter(x => x.ok && x.suite?.failuresAllowed).map(x => `${x.d.family}|${x.d.variant}|${x.d.arch}`));
  // a demand run whole whose runner wrote no records: its one line is a job that did not report
  const silent = new Map(judged.filter(x => x.unreported?.whole).map(x => [`${x.d.family}|${x.d.variant}|${x.d.arch}`, x.unreported!]));
  const req = ledger.filter(l => l.strength === 'required');
  const known = req.filter(l => l.outcome !== 'pass' && allowed.has(`${l.family}|${l.variant}|${l.arch}`));
  const bad = req.filter(l => l.outcome !== 'pass' && !allowed.has(`${l.family}|${l.variant}|${l.arch}`)).sort((a, b) => rankOf(a.outcome) - rankOf(b.outcome));
  const by = new Map<string, number>();
  for (const l of bad) by.set(l.outcome, (by.get(l.outcome) ?? 0) + 1);
  const out = [`ledger: ${req.length} required items: ${req.length - known.length - bad.length} passed, ${known.length} known failures (suites that allow them)${bad.length ? `, ${[...by].map(([k, n]) => `${n} ${k}`).join(', ')}` : ''}; ${ledger.length - req.length} recommended or diagnostic`];
  // the printed lines: one per failure, one per group of items with one cause
  const groups = new Map<string, { rank: number; lines: LedgerLine[] }>();
  for (const l of bad) {
    const demand = `${l.family}|${l.variant}|${l.arch}`;
    const dead = !!l.unreported || silent.has(demand);
    const single = !dead && (l.outcome === 'fail' || l.outcome === 'flaky');
    const key = single ? `item|${demand}|${l.item}` : `${dead ? 'unreported' : l.outcome}|${demand}|${l.job ?? ''}|${dead ? '' : (l.note ?? '')}`;
    const g = groups.get(key) ?? { rank: rankOf(dead ? 'unreported' : l.outcome), lines: [] };
    g.lines.push(l);
    groups.set(key, g);
  }
  const entries = [...groups.values()].sort((a, b) => a.rank - b.rank);
  const lineOf = ({ lines }: { lines: LedgerLine[] }): string => {
    const l = lines[0]!;
    const what = `${l.family}${l.variant ? ` ${l.variant}` : ''} @${l.arch}`;
    const s = silent.get(`${l.family}|${l.variant}|${l.arch}`);
    const log = l.job ? `  [${l.job}] npm run gate -- log ${id} --job ${l.job}` : '';
    if (s) return `  ${what}: ${unreportedText(s)}${log}`;
    if (l.unreported) return `  ${what}: did not report (${lines.length} item${lines.length === 1 ? '' : 's'}): ${l.unreported.how}${l.unreported.line ? `: ${l.unreported.line}` : ''}${log}`;
    const items = lines.length === 1 ? l.item : `${lines.length} items (${lines.slice(0, 3).map(x => x.item).join(', ')}${lines.length > 3 ? ', …' : ''})`;
    return `  ${l.outcome.padEnd(8)} ${what}  ${items}${l.job ? `  [${l.job}]` : ''}${l.note ? `  (${l.note})` : ''}`;
  };
  for (const e of entries.slice(0, max)) out.push(lineOf(e));
  if (entries.length > max && max) out.push(`  … and ${entries.slice(max).reduce((n, e) => n + e.lines.length, 0)} more items (npm run gate -- ledger ${id})`);
  // a log to read: an item that failed or could not run, or did not run after a job that did not pass; not one that
  // never ran because its request ended (superseded, cancelled: no job)
  if (bad.some(l => rankOf(l.outcome) < 3 || (l.outcome === 'not-run' && l.job))) out.push(`  why they failed: npm run gate -- log ${id} (a job's log: --job J)`);
  return out;
}

/** `gate log`'s arguments: the request, a demand (SUITE[@ARCH]), and its options */
/** what each server command takes besides request ids (`log` parses its own: logOptions) */
const SERVER_OPTIONS: Record<string, { flags: string[]; values: string[]; ids: boolean; hint?: Record<string, string> }> = {
  wait: { flags: ['--as-configured'], values: ['--json'], ids: true, hint: { '--detach': 'to submit without waiting, pass --detach to the event' } },
  status: { flags: ['--all', '--head'], values: [], ids: true },
  explain: { flags: [], values: [], ids: true },
  ledger: { flags: [], values: [], ids: true, hint: { '--verbose': "a job's log and its failing items' errors: npm run gate -- log ID" } },
  cancel: { flags: ['--force'], values: [], ids: true },
  hosts: { flags: [], values: [], ids: false },
};

/** a server command's arguments, checked: an option it does not take, an option without its value, or an argument
 * `hosts` does not take throws (exit 2), naming what it does take (CTK-033 C5) */
export function serverArgs(cmd: string, args: string[]): { ids: string[]; json?: string; asConfigured: boolean; all?: boolean; head?: boolean; force?: boolean; log?: ReturnType<typeof logOptions> } {
  if (cmd === 'log') return { ids: [], asConfigured: false, log: logOptions(args) };
  const spec = SERVER_OPTIONS[cmd];
  if (!spec) throw new Error(`${cmd}: not a server command`);
  const takes = [...spec.values.map(v => `${v} ${v === '--json' ? 'FILE' : 'VALUE'}`), ...spec.flags];
  const what = takes.length ? `${cmd} takes ${takes.join(', ')}` : `${cmd} takes no options`;
  const ids: string[] = [];
  const out: { ids: string[]; json?: string; asConfigured: boolean; all?: boolean; head?: boolean; force?: boolean } = { ids, asConfigured: false };
  for (let i = 0; i < args.length; i++) {
    const x = args[i]!;
    if (spec.values.includes(x)) {
      const v = args[++i];
      if (v === undefined || v.startsWith('-')) throw new Error(`${cmd}: ${x} needs a value (${what})`);
      if (x === '--json') out.json = v;
    } else if (spec.flags.includes(x)) {
      if (x === '--as-configured') out.asConfigured = true;
      if (x === '--all') out.all = true;
      if (x === '--head') out.head = true;
      if (x === '--force') out.force = true;
    } else if (x.startsWith('-')) {
      throw new Error(`${cmd}: unknown option ${x} (${what}${spec.hint?.[x] ? `; ${spec.hint[x]}` : ''})`);
    } else if (!spec.ids) throw new Error(`${cmd}: takes no arguments, not ${x}`);
    else ids.push(x);
  }
  if (out.head && (ids.length || out.all)) throw new Error(`status: --head takes no request ids and no --all: it lists the requests on this tree, whoever sent them`);
  return out;
}

/** a job's id (`j1226`), as the ledger prints it */
const JOB_ID = /^j\d+$/;

export function logOptions(args: string[]): { id: string; opts: { suite?: string; arch?: string; item?: string; job?: string; tail?: number } } {
  const pos: string[] = [];
  const opts: { suite?: string; arch?: string; item?: string; job?: string; tail?: number } = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const v = () => {
      const x = args[++i];
      if (x === undefined) throw new Error(`log: ${a} needs a value`);
      return x;
    };
    if (a === '--tail') {
      opts.tail = Number(v());
      if (!Number.isInteger(opts.tail) || opts.tail < 1) throw new Error('log: --tail takes a number of lines');
    } else if (a === '--item') opts.item = v();
    else if (a === '--job') opts.job = v();
    else if (a.startsWith('--')) throw new Error(`log: unknown option ${a} (log ID [SUITE[@ARCH]] [--tail N] [--item ITEM] [--job J])`);
    else pos.push(a);
  }
  if (!pos.length || pos.length > 2) throw new Error('log: a request id, and at most one demand: log ID [SUITE[@ARCH]] [--tail N] [--item ITEM] [--job J]');
  // a job id alone is its request's log of that job (CTK-035); with --job it would name two jobs
  if (JOB_ID.test(pos[0]!) && opts.job) throw new Error(`log: ${pos[0]} is a job id; give it alone (log ${pos[0]}), or a request id with --job`);
  if (pos[1]) {
    const at = pos[1].lastIndexOf('@');
    opts.suite = at > 0 ? pos[1].slice(0, at) : pos[1];
    if (at > 0) opts.arch = pos[1].slice(at + 1);
  }
  return { id: pos[0]!, opts };
}

/** `gate log`'s text: per job, its demand, host and failing items (with their errors), then the end of its log. A demand
 * whose failures its suite allows is one line unless it was named */
export function logLines(id: string, parts: LogPart[], judged: DemandVerdict[], roots: Record<string, string>, named: boolean): string[] {
  const allowed = new Set(judged.filter(x => x.ok && x.suite?.failuresAllowed).map(x => `${x.d.suite ?? x.d.family}@${x.d.arch}`));
  const out: string[] = [];
  const known = new Map<string, number>();
  for (const p of parts) {
    const what = `${p.suite}@${p.arch}`;
    if (!named && allowed.has(what)) {
      known.set(what, (known.get(what) ?? 0) + p.items.length);
      continue;
    }
    const where = p.job ? `job ${p.job}${p.host ? ` on ${p.host}` : ''}` : 'no job';
    out.push(`${id} ${p.suite} @${p.arch} (${where}${p.strength !== 'required' ? `, ${p.strength}` : ''}): ${p.items.length ? `${p.items.length} item${p.items.length === 1 ? '' : 's'} did not pass${allowed.has(what) ? ' (known failures: the suite allows them)' : ''}` : 'its items passed'}`);
    // items that share an outcome and an error (a job that did not report them) are one line when there are three or
    // more; every other item is a line of its own (CTK-035)
    const err = (e: string | undefined): string => (e ? `: ${e.split('\n').slice(0, 3).join(' / ').slice(0, 400)}` : '');
    const same = new Map<string, LogPart['items']>();
    for (const it of p.items) same.set(`${it.outcome}|${it.error ?? ''}`, [...(same.get(`${it.outcome}|${it.error ?? ''}`) ?? []), it]);
    const rows = [...same.values()].flatMap(g => (g.length >= 3 ? [`  ${g.length} items (${g.slice(0, 3).map(x => x.item).join(', ')}${g.length > 3 ? ', …' : ''}): ${g[0]!.outcome}${err(g[0]!.error)}`] : g.map(it => `  ${it.item}: ${it.outcome}${err(it.error)}`)));
    for (const r of rows.slice(0, 20)) out.push(r);
    if (rows.length > 20) out.push(`  … and ${rows.length - 20} more (npm run gate -- log ${id} ${what} --item ITEM)`);
    if (p.log) {
      const root = p.host ? roots[p.host] : undefined;
      out.push(`  ${p.host}:${root ? `${root.replace(/\/+$/, '')}/` : ''}${p.dir}/log, its last ${p.log.length} lines:`);
      for (const l of p.log) out.push(`    | ${l}`);
    } else if (p.why) out.push(`  (no log: ${p.why})`);
  }
  for (const [what, n] of known) out.push(`${id} ${what.replace('@', ' @')}: ${n} known failures (the suite allows them; npm run gate -- log ${id} ${what} shows them)`);
  if (!parts.length) out.push(`${id}: no item that has an outcome failed (npm run gate -- log ${id} SUITE: a demand's jobs anyway; status ${id}: what is pending)`);
  return out;
}

function neighbourLines(job: string, n: NonNullable<DemandRecords['jobs'][number]['neighbours']>): string[] {
  const at = (x: typeof n.start) => `${x.cores} cores of other work (${x.jobs.join('; ') || 'none'})${x.load ? `, load ${x.load.map(l => l.toFixed(2)).join(' ')}` : ''}`;
  return [`timed job ${job}: at its start ${at(n.start)}`, ...(n.end ? [`timed job ${job}: at its end ${at(n.end)}`] : [])];
}

interface HostView {
  name: string;
  arch: string;
  cores: number;
  capacity?: number;
  why?: string;
  state: string;
  executor?: string;
  load?: number[];
  nproc?: number;
  sampled?: string;
  quietCores?: number;
  charged?: number;
  /** the run-queue wait on the gate's CPUs (CTK-044), and the host's PSI */
  pressure?: number;
  psi?: number;
  memAvailKb?: number;
  memTotalKb?: number;
  paused?: boolean;
  measuring?: boolean;
  running: string[] | number;
}

function hostLines(hs: HostView[]): string[] {
  const out: string[] = [];
  for (const h of hs) {
    const gib = (kb: number) => (kb / 1024 / 1024).toFixed(1);
    out.push(`${h.name} (${h.arch}): ${h.state}, executor ${h.executor ?? '?'}; may use ${h.capacity ?? h.cores} of ${h.cores} cores${h.why ? ` (${h.why})` : ''}${h.charged !== undefined ? `, ${h.charged} charged` : ''}${h.load ? `; load ${h.load.join(' ')} of ${h.nproc} CPUs, sampled ${h.sampled}` : ''}${h.pressure !== undefined ? `; CPU wait ${Math.round(h.pressure * 100)} % on the gate's CPUs${h.psi !== undefined ? ` (host PSI ${Math.round(h.psi * 100)} %)` : ''}` : ''}${h.memAvailKb !== undefined && h.memTotalKb !== undefined ? `; ${gib(h.memAvailKb)} of ${gib(h.memTotalKb)} GiB free` : ''}${h.paused ? '; overcommit paused by CPU pressure' : ''}${h.measuring ? '; a timed run measures (timing lock held)' : ''}${h.quietCores !== undefined ? `; ${h.quietCores} cores beside a timed run` : ''}`);
    for (const r of Array.isArray(h.running) ? h.running : []) out.push(`  ${r}`);
  }
  return out;
}
