// cli.ts — `npm run gate -- EVENT …`: the client of gated (CTK-029 design §7 phase 4, §9). It plans with the planner
// (tools/gate/events.ts) with the hosts' toolchains from the server (so that the demands' fingerprints are comparable
// across trees: the server reuses passes by them), uploads the worktree to the hosts that will run it, submits to the
// server on uu, and waits for the verdict, which it judges with this tree's tools/gate/suites.ts (verdict.ts): the
// request's own tree, since the client submits the worktree it runs in. `wait`, `status` and `ledger` from another
// checkout say when they judge a request of another tree.
//
//   npm run gate -- test|checkpoint|pr|integrate|sweep|campaign [options]
//     --base REV --changed f,g --engines a,b --parts r,s --campaigned r,s --seeds N    as for `plan`
//     --suites p,q     only these suites of the plan (names, prefixes up to a slash, or globs)
//     --detach         submit, print the request ids, return; `wait` picks them up
//     --dry-run        print the plan and where the tree would go, and stop
//     --requester W    who asks (default: this worktree's directory); --task T (default: the branch)
//     --json FILE      the views, the verdicts and the ledgers as JSON
//   npm run gate -- timing --label L [--out DIR] [--arch x64] -- BENCH-ARGS…
//                    a timed tools/bench run (build, then tools/uu/timed.sh) on uu's reserved CPU, kept quiet (§6.4);
//                    its results come back to DIR (default tools/bench/out/results); tools/bench/uu.sh calls this
//   npm run gate -- wait ID…        the verdict of requests submitted earlier (judged with this tree's suites.ts)
//   npm run gate -- status [ID]     the active requests and the last ended ones, or one
//   npm run gate -- explain ID      why a request's jobs are not running
//   npm run gate -- ledger ID       a request's items that did not pass, with the counts
//   npm run gate -- cancel ID
//   npm run gate -- hosts           each host: its cores, what it may use now and why, its load, its jobs
//   npm run gate -- server up|down|status|attach HOST      the deployment (deploy.ts)
//
// The old in-process driver stays reachable as `npm run gate -- --local quick|affected|full …` until it is deleted
// (tasks.md).

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { isGit, treeInfo } from '../../gate/cache.ts';
import { EVENTS } from '../../gate/events.ts';
import type { Event } from '../../gate/events.ts';
import { HOSTS } from '../../gate/hosts.ts';
import { matches } from '../../gate/select.ts';
import { SUITES } from '../../gate/suites.ts';
import { REPO } from './catalogue.ts';
import { connect } from './client.ts';
import type { Client } from './client.ts';
import { forward, GATED, serverCommand, SSH, upload } from './deploy.ts';
import { planTree } from './plan.ts';
import type { TreePlanOptions } from './plan.ts';
import type { DemandRecords } from './remote.ts';
import { render } from './render.ts';
import type { Arch, LedgerLine, RequestSpec, RequestView } from './types.ts';
import { judgeRequest, renderVerdict } from './verdict.ts';
import type { DemandVerdict } from './verdict.ts';

const log = (l: string) => process.stderr.write(`${l}\n`);
const clock = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`;

/** the bench run of a timing request: build on a throughput core, then the timed run under tools/uu/timed.sh */
const TIMED = `set -euo pipefail
label=$1 commit=$2; shift 2
res=$HOME/ctk-uu/results/$label
n="node --conditions=ctk-source --stack-size=4000"
$n tools/bench/bench.ts build "$@"
CTK_COMMIT=$commit CTK_GATED_TIMING=1 bash tools/uu/timed.sh "$res" $n tools/bench/bench.ts run --no-build --label "$label" --out "$res.json" "$@"`;

export async function main(argv: string[]): Promise<number> {
  const cmd = argv[0] ?? '';
  if (cmd === 'server') return serverCommand(argv.slice(1), REPO);
  if ((EVENTS as readonly string[]).includes(cmd)) return submitEvent(cmd as Event, argv.slice(1));
  if (!['wait', 'status', 'explain', 'ledger', 'cancel', 'hosts'].includes(cmd)) {
    log(`gate: ${cmd ? `unknown command ${cmd}` : 'a command'}: ${EVENTS.join(', ')}, wait, status, explain, ledger, cancel, hosts, server; or --local quick|affected|full for the old driver`);
    return 2;
  }
  const fwd = await forward();
  const c = await connect(fwd.path);
  try {
    // request ids: the arguments that are neither options nor their values
    const ids = argv.slice(1).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--json');
    switch (cmd) {
      case 'wait':
        return await waitFor(c, ids, { json: opt(argv, '--json') });
      case 'status': {
        const views = ids.length ? await Promise.all(ids.map(id => c.status(id))) : await c.requests();
        for (const v of views) {
          const lines = render(v);
          // the scheduler's verdict is per item; an ended request's verdict is suites.ts's, as wait prints it
          // (known failures pass by their counts)
          if (v.state !== 'active') {
            const judged = judgeRequest((await c.records(v.id)) ?? [], SUITES);
            const word = v.state === 'done' && judged.ok ? 'PASS' : 'FAIL';
            if (!lines[0]!.startsWith(word)) {
              lines[0] = lines[0]!.replace(/^\S+/, word);
              lines.push(`  (by suites.ts; the scheduler's item verdict is ${v.verdict})`);
            }
            const other = otherTree(v);
            if (other) lines.push(other);
          }
          process.stdout.write(`${lines.join('\n')}\n`);
        }
        if (!views.length) process.stdout.write('no requests\n');
        return 0;
      }
      case 'explain':
        for (const id of ids) process.stdout.write(`${id}:\n  ${(await c.explain(id)).join('\n  ') || 'nothing to wait for'}\n`);
        return 0;
      case 'ledger':
        for (const id of ids) {
          const recs = await c.records(id);
          const judged = recs ? judgeRequest(recs, SUITES).demands : [];
          process.stdout.write(`${id}:\n${ledgerLines(await c.ledger(id), judged, 50).join('\n')}\n`);
        }
        return 0;
      case 'cancel':
        for (const id of ids) await c.cancel(id);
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

function opt(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

async function submitEvent(event: Event, argv: string[]): Promise<number> {
  const list = (v: string | undefined) => (v ?? '').split(',').filter(Boolean);
  const dash = argv.indexOf('--');
  const extra = dash >= 0 ? argv.slice(dash + 1) : [];
  const args = dash >= 0 ? argv.slice(0, dash) : argv;
  const o: TreePlanOptions = { event };
  let only: string[] = [];
  let detach = false;
  let dry = false;
  let json: string | undefined;
  let label: string | undefined;
  let out = join(REPO, 'tools/bench/out/results');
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
    else if (a === '--suites') only = list(v());
    else if (a === '--detach') detach = true;
    else if (a === '--dry-run') dry = true;
    else if (a === '--json') json = resolve(v());
    else if (a === '--label') label = v();
    else if (a === '--out') out = resolve(v());
    else throw new Error(`unknown argument ${a}`);
  }
  if (!isGit(REPO)) throw new Error('gated needs a git worktree: the tree it uploads is its hash');
  const info = treeInfo(REPO);
  const tree = info.hash.slice(0, 16);
  o.requester ??= basename(REPO);
  o.task ??= branch() ?? 'worktree';
  // the server first: its hosts' toolchains are the fingerprints' toolchain part (a dry run plans without them)
  const fwd = dry ? null : await forward();
  const c = fwd ? await connect(fwd.path) : null;
  try {
    if (c) o.toolchains = await c.toolchains();
    return await submitPlanned(event, o, { c, info, tree, only, detach, dry, json, label, out, extra });
  } finally {
    c?.close();
    fwd?.close();
  }
}

async function submitPlanned(
  event: Event,
  o: TreePlanOptions,
  a: { c: Client | null; info: ReturnType<typeof treeInfo>; tree: string; only: string[]; detach: boolean; dry: boolean; json: string | undefined; label: string | undefined; out: string; extra: string[] },
): Promise<number> {
  const { c, info, tree, only, detach, dry, json, label, out, extra } = a;
  const pl = planTree(o);
  const notes: string[] = [...pl.notes];
  const known = Object.keys(o.toolchains ?? {});
  if (!dry) notes.push(known.length ? `fingerprints with the toolchains of ${known.join(', ')} (from the server's executors)` : "no host's toolchain is known: every fingerprint ends in `?`, and evidence is reused on this tree only");
  let requests: RequestSpec[] = pl.requests.map(r => ({ ...r, tree }));
  if (event === 'timing') {
    if (!label || !/^[\w.-]+$/.test(label)) throw new Error('timing needs --label NAME (letters, digits, . _ -): the results are ~/ctk-uu/results/NAME.*');
    const commit = `${info.head}${info.dirty ? '+' : ''}`;
    requests = requests.map(r => ({ ...r, task: `timing/${label}`, demands: r.demands.map(d => (d.family === 'bench/timed' ? { ...d, params: { argv: JSON.stringify(['bash', '-c', TIMED, 'timed', label!, commit, ...extra]), label: label!, commit } } : d)) }));
  }
  if (only.length)
    requests = requests.map(r => ({ ...r, demands: r.demands.filter(d => only.some(p => matches(d.suite ?? d.family, p) || matches(d.family, p))) }));
  // what gated cannot run yet: a family without a runner (Csmith is CTK-011's ticket script)
  for (const r of requests)
    for (const d of r.demands) if (!d.suite && !d.params?.['argv']) notes.push(`${d.family}: no runner in tools/gate yet, not submitted${d.family === 'csmith' ? ' (Csmith: CTK-011\'s scripts/40-csmith.ts)' : ''}`);
  requests = requests.map(r => ({ ...r, demands: r.demands.filter(d => d.suite || d.params?.['argv']) })).filter(r => r.demands.length);
  const archs = new Set(requests.flatMap(r => r.demands.map(d => d.arch)));
  const hosts = [GATED.server, ...(archs.has('arm64') ? GATED.hosts.filter(h => HOSTS[h]!.arch === 'arm64') : [])];
  for (const r of requests) {
    const items = r.demands.reduce((n, d) => n + d.items.length, 0);
    log(`${r.event} ${r.task} for ${r.requester} on tree ${tree}${info.dirty ? ` (HEAD ${info.head} + changes)` : ` (HEAD ${info.head})`}: ${r.demands.length} demands, ${items} items before listing${r.weight ? `, weight ${r.weight}` : ''}`);
    for (const d of r.demands) log(`  ${d.strength.padEnd(12)}${(d.suite ?? d.family).padEnd(36)}${d.arch}`);
  }
  for (const n of notes) log(`  ${n}`);
  if (!requests.length) {
    log('nothing to submit');
    return 0;
  }
  if (dry || !c) {
    log(`would upload the tree to ${hosts.join(', ')} and submit ${requests.length} request(s) to the server on ${GATED.server}`);
    return 0;
  }
  {
    await upload(REPO, tree, hosts, log);
    const ids: string[] = [];
    for (const r of requests) {
      const s = await c.submitNoted(r);
      ids.push(s.id);
      log(`submitted ${s.id}: ${r.event} ${r.task}${s.notes.length ? `\n  ${s.notes.join('\n  ')}` : ''}`);
    }
    if (detach) {
      process.stdout.write(`${ids.join(' ')}\n`);
      log(`npm run gate -- wait ${ids.join(' ')}   (explain ID: why one waits)`);
      return 0;
    }
    const code = await waitFor(c, ids, { json });
    if (event === 'timing' && label) {
      const h = HOSTS[GATED.server]!;
      mkdirSync(out, { recursive: true });
      const r = spawnSync('rsync', ['-a', '-e', SSH.join(' '), ...['json', 'md', 'csv', 'state.txt'].map(x => `${h.ssh}:ctk-uu/results/${label}.${x}`), `${out}/`], { encoding: 'utf8' });
      log(r.status === 0 ? `results: ${out}/${label}.{json,md,csv,state.txt}` : `the results could not be fetched: ${r.stderr.trim()}`);
    }
    return code;
  }
}

/** a note when this checkout's suites.ts judges a request of another tree */
function otherTree(v: RequestView): string | null {
  try {
    const mine = treeInfo(REPO).hash.slice(0, 16);
    return v.tree === mine ? null : `  (judged with this checkout's tools/gate/suites.ts, tree ${mine}; the request ran tree ${v.tree}: wait from that tree's checkout for its own expectations)`;
  } catch {
    return null;
  }
}

function branch(): string | null {
  try {
    const b = execFileSync('git', ['-C', REPO, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return b && b !== 'HEAD' ? b : null;
  } catch {
    return null;
  }
}

/** wait for requests, then judge each with this tree's suites.ts; 0 when every one passed */
export async function waitFor(c: Client, ids: string[], o: { json?: string | undefined } = {}): Promise<number> {
  const t0 = Date.now();
  const tick = setInterval(() => {
    void Promise.all(ids.map(id => c.status(id).catch(() => null))).then(vs => {
      for (const v of vs) if (v && v.state === 'active') log(`[${clock(Date.now() - t0)}] ${v.id}: ${v.items.total - v.items.pending} of ${v.items.total} items have an outcome`);
    });
  }, 60_000);
  let views: RequestView[];
  try {
    views = await Promise.all(ids.map(id => c.wait(id)));
  } finally {
    clearInterval(tick);
  }
  let ok = true;
  const dump: unknown[] = [];
  for (const v of views) {
    const recs = (await c.records(v.id)) ?? [];
    const ledger = await c.ledger(v.id);
    const judged = judgeRequest(recs, SUITES);
    const pass = v.state === 'done' && judged.ok;
    ok &&= pass;
    const took = v.finishedAt !== null ? clock(v.finishedAt - v.submittedAt) : '?';
    process.stdout.write(`${pass ? 'PASS' : 'FAIL'}  ${v.event} ${v.task} (${v.id}) on tree ${v.tree} after ${took}: ${v.items.total} items, ${v.items.run} run, ${v.items.shared} shared, ${v.items.cached} already proven${v.items.deferred ? `, ${v.items.deferred} deferred (budget)` : ''}${v.state !== 'done' ? `; the request was ${v.state}` : ''}\n`);
    const other = otherTree(v);
    if (other) process.stdout.write(`${other}\n`);
    process.stdout.write(`${renderVerdict(judged.demands).join('\n')}\n`);
    if (v.event === 'pr' || v.event === 'integrate' || !pass) process.stdout.write(`${ledgerLines(ledger, judged.demands, pass ? 0 : 20).join('\n')}\n`);
    for (const d of recs) for (const j of d.jobs) if (j.neighbours) process.stdout.write(`${neighbourLines(j.id, j.neighbours).join('\n')}\n`);
    dump.push({ view: v, verdicts: judged.demands.map(x => ({ suite: x.d.suite ?? x.d.family, arch: x.d.arch, hosts: x.hosts, ok: x.ok, records: x.records, verdicts: x.verdicts, missing: x.missing, deferred: x.deferred, jobs: x.d.jobs })), ledger });
  }
  if (o.json) writeFileSync(o.json, `${JSON.stringify(dump, null, 1)}\n`);
  return ok ? 0 : 1;
}

/** a request's ledger in a few lines: the required items by outcome, known failures apart, and those that did not pass */
export function ledgerLines(ledger: LedgerLine[], judged: DemandVerdict[], max: number): string[] {
  const allowed = new Set(judged.filter(x => x.ok && SUITES.find(s => s.name === x.d.suite)?.failuresAllowed).map(x => `${x.d.family}|${x.d.variant}|${x.d.arch}`));
  const req = ledger.filter(l => l.strength === 'required');
  const known = req.filter(l => l.outcome !== 'pass' && allowed.has(`${l.family}|${l.variant}|${l.arch}`));
  const bad = req.filter(l => l.outcome !== 'pass' && !allowed.has(`${l.family}|${l.variant}|${l.arch}`));
  const by = new Map<string, number>();
  for (const l of bad) by.set(l.outcome, (by.get(l.outcome) ?? 0) + 1);
  const out = [`ledger: ${req.length} required items: ${req.length - known.length - bad.length} passed, ${known.length} known failures (suites that allow them)${bad.length ? `, ${[...by].map(([k, n]) => `${n} ${k}`).join(', ')}` : ''}; ${ledger.length - req.length} recommended or diagnostic`];
  for (const l of bad.slice(0, max)) out.push(`  ${l.outcome.padEnd(8)} ${l.family}${l.variant ? ` ${l.variant}` : ''} @${l.arch}  ${l.item}${l.note ? `  (${l.note})` : ''}`);
  if (bad.length > max && max) out.push(`  … and ${bad.length - max} more (npm run gate -- ledger ID)`);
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
  running: string[] | number;
}

function hostLines(hs: HostView[]): string[] {
  const out: string[] = [];
  for (const h of hs) {
    out.push(`${h.name} (${h.arch}): ${h.state}, executor ${h.executor ?? '?'}; may use ${h.capacity ?? h.cores} of ${h.cores} cores${h.why ? ` (${h.why})` : ''}${h.load ? `; load ${h.load.join(' ')} of ${h.nproc} CPUs, sampled ${h.sampled}` : ''}${h.quietCores !== undefined ? `; ${h.quietCores} cores beside a timed run` : ''}`);
    for (const r of Array.isArray(h.running) ? h.running : []) out.push(`  ${r}`);
  }
  return out;
}
