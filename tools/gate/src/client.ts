// client.ts — talk to a gated server (src/server.ts) over its socket.
//
//   node src/client.ts --socket PATH submit REQUEST.json [--detach]    submit; wait for the verdict unless detached
//   node src/client.ts --socket PATH wait ID                           exit 0 on pass, 1 otherwise
//   node src/client.ts --socket PATH status ID | explain ID | cancel ID | hosts

import { readFileSync } from 'node:fs';
import { connect as netConnect } from 'node:net';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { render } from './render.ts';
import type { DemandRecords } from './evidence.ts';
import type { LogPart } from './remote.ts';
import type { ToolVersions } from '../inputs.ts';
import type { Arch, ForecastResult, LedgerLine, RequestFilter, RequestSpec, RequestView } from './types.ts';

export interface Client {
  submit(spec: RequestSpec): Promise<string>;
  /** submit, with what the server noted while preparing it (items listed, data checked), its items once listed and when
   * it is expected to end (a server from before CTK-035 sends neither) */
  submitNoted(spec: RequestSpec): Promise<{ id: string; notes: string[]; items?: number; eta?: ForecastResult }>;
  /** when an active request is expected to end (Scheduler.forecast); null: it is not active, or the server does not say */
  estimate(id: string): Promise<ForecastResult | null>;
  ledger(id: string): Promise<LedgerLine[]>;
  records(id: string): Promise<DemandRecords[] | null>;
  /** a request's failing items and the end of their jobs' logs (remote.ts log) */
  log(id: string, o?: { suite?: string; arch?: string; item?: string; job?: string; tail?: number }): Promise<LogPart[]>;
  /** the active requests and the last ended, of the filter's requester or worktree (none: everyone's) */
  requests(filter?: RequestFilter): Promise<RequestView[]>;
  /** the requests that have a job's outcomes, and the one to show for it: the asker's own first (`by`), else the one it
   * was made for (`gate log jN`, CTK-035) */
  job(id: string, by?: { requester: string; worktree: string }): Promise<{ request: string; requests: string[] }>;
  /** the request's final report */
  wait(id: string): Promise<RequestView>;
  status(id: string): Promise<RequestView>;
  explain(id: string): Promise<string[]>;
  /** `by`: who cancels (requester and worktree); a request of another requester and worktree needs `force` */
  cancel(id: string, o?: { by?: { requester: string; worktree: string }; force?: boolean }): Promise<void>;
  hosts(): Promise<unknown[]>;
  /** the versions each architecture's jobs run with (remote.ts toolchains), for the planner's fingerprints */
  toolchains(): Promise<Partial<Record<Arch, ToolVersions>>>;
  /** the gate code the server runs (code.ts), or null when it does not say (a server from before CTK-033 B4) */
  serverCode(): Promise<string | null>;
  /** a read-only query of the server's job database (db.ts, CTK-037) */
  db(sql: string, limit?: number): Promise<{ columns: string[]; rows: unknown[][]; truncated: boolean }>;
  /** a consistent copy of the job database, beside it on the server's host: its path there and its size */
  dbSnapshot(): Promise<{ path: string; bytes: number }>;
  close(): void;
}

export function connect(path: string): Promise<Client> {
  return new Promise((ok, fail) => {
    const socket = netConnect(path);
    const pending = new Map<number, { ok: (v: Record<string, unknown>) => void; fail: (e: Error) => void }>();
    let n = 0;
    const ask = (m: object): Promise<Record<string, unknown>> =>
      new Promise((res, rej) => {
        pending.set(++n, { ok: res, fail: rej });
        socket.write(`${JSON.stringify({ re: n, ...m })}\n`);
      });
    // the socket's errors end the connection (below); readline re-emits them, and must not end the process
    createInterface({ input: socket }).on('error', () => {}).on('line', line => {
      const m = JSON.parse(line) as Record<string, unknown> & { re?: number; error?: string };
      const p = pending.get(m.re ?? -1);
      if (!p) return;
      pending.delete(m.re!);
      if (m.error) p.fail(new Error(m.error));
      else p.ok(m);
    });
    socket.once('error', fail);
    socket.once('close', () => {
      for (const p of pending.values()) p.fail(new Error('the connection closed'));
    });
    socket.once('connect', () =>
      ok({
        submit: async spec => (await ask({ op: 'submit', spec }))['id'] as string,
        submitNoted: async spec => {
          const r = await ask({ op: 'submit', spec });
          return { id: r['id'] as string, notes: (r['notes'] as string[] | undefined) ?? [], ...(typeof r['items'] === 'number' ? { items: r['items'] } : {}), ...(r['eta'] ? { eta: r['eta'] as ForecastResult } : {}) };
        },
        estimate: id => ask({ op: 'estimate', id }).then(
          r => (r['eta'] as ForecastResult | null | undefined) ?? null,
          () => null, // `unknown op estimate`: a server from before CTK-035
        ),
        ledger: async id => (await ask({ op: 'ledger', id }))['ledger'] as LedgerLine[],
        records: async id => (await ask({ op: 'records', id }))['records'] as DemandRecords[] | null,
        log: async (id, o = {}) => (await ask({ op: 'log', id, opts: o }))['parts'] as LogPart[],
        requests: async filter => (await ask({ op: 'requests', ...(filter ? { filter } : {}) }))['views'] as RequestView[],
        job: async (id, by) => {
          const r = await ask({ op: 'job', id, ...(by ? { by } : {}) });
          return { request: r['request'] as string, requests: r['requests'] as string[] };
        },
        wait: async id => (await ask({ op: 'wait', id }))['view'] as RequestView,
        status: async id => (await ask({ op: 'status', id }))['view'] as RequestView,
        explain: async id => (await ask({ op: 'explain', id }))['lines'] as string[],
        cancel: async (id, o = {}) => void (await ask({ op: 'cancel', id, ...(o.by ? { by: o.by } : {}), ...(o.force ? { force: true } : {}) })),
        hosts: async () => (await ask({ op: 'hosts' }))['hosts'] as unknown[],
        toolchains: async () => ((await ask({ op: 'toolchains' }))['toolchains'] ?? {}) as Partial<Record<Arch, ToolVersions>>,
        serverCode: () => ask({ op: 'code' }).then(
          m => (typeof m['code'] === 'string' ? m['code'] : null),
          () => null, // `unknown op code`: an older server
        ),
        db: async (sql, limit) => {
          const r = await ask({ op: 'db', sql, ...(limit ? { limit } : {}) });
          return { columns: r['columns'] as string[], rows: r['rows'] as unknown[][], truncated: !!r['truncated'] };
        },
        dbSnapshot: async () => {
          const r = await ask({ op: 'db-snapshot' });
          return { path: String(r['path']), bytes: Number(r['bytes']) };
        },
        close: () => socket.end(),
      }),
    );
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--socket');
  if (at < 0 || !args[at + 1]) throw new Error('--socket PATH is needed');
  const [op, what] = args.filter((a, i) => i !== at && i !== at + 1 && a !== '--detach');
  const client = await connect(args[at + 1]!);
  let code = 0;
  const show = (v: RequestView): void => {
    console.log(render(v).join('\n'));
    code = v.verdict === 'pass' ? 0 : 1;
  };
  if (op === 'submit') {
    const id = await client.submit(JSON.parse(readFileSync(what!, 'utf8')) as RequestSpec);
    if (args.includes('--detach')) console.log(id);
    else show(await client.wait(id));
  } else if (op === 'wait') show(await client.wait(what!));
  else if (op === 'status') console.log(render(await client.status(what!)).join('\n'));
  else if (op === 'explain') console.log((await client.explain(what!)).join('\n'));
  else if (op === 'cancel') await client.cancel(what!);
  else if (op === 'hosts') console.log(JSON.stringify(await client.hosts(), null, 1));
  else throw new Error(`unknown command ${String(op)}: submit, wait, status, explain, cancel, hosts`);
  client.close();
  process.exitCode = code;
}
