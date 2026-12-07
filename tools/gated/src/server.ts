// server.ts — the scheduler as a process that outlives the ones who ask it: a unix socket, JSON lines.
//
//   node src/server.ts --socket PATH --config FILE     FILE's default export: LocalOptions (src/local.ts)
//
// A client writes one JSON object per line and gets one line back for each, with the same `re`:
//
//   {"re":1,"op":"submit","spec":{…RequestSpec}}   -> {"re":1,"id":"r7"}
//   {"re":2,"op":"wait","id":"r7"}                 -> {"re":2,"view":{…}}     when the request ends
//   {"re":3,"op":"status","id":"r7"}               -> {"re":3,"view":{…}}     now
//   {"re":4,"op":"explain","id":"r7"}              -> {"re":4,"lines":[…]}
//   {"re":5,"op":"cancel","id":"r7"}               -> {"re":5,"ok":true}
//   {"re":6,"op":"hosts"}                          -> {"re":6,"hosts":[…]}
//
// A client that goes away changes nothing: its requests run on, and anyone may wait for them later.

import { existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import type { Server as NetServer, Socket } from 'node:net';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Local } from './local.ts';
import type { LocalOptions } from './local.ts';
import type { RequestSpec } from './types.ts';

interface Message {
  re?: number;
  op?: string;
  id?: string;
  spec?: RequestSpec;
}

export class Server {
  local: Local;
  private path: string;
  private net: NetServer;
  private sockets = new Set<Socket>();

  constructor(local: Local, path: string) {
    this.local = local;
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

  private serve(socket: Socket): void {
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('error', () => {}); // a client that vanished
    const say = (o: object): void => {
      if (!socket.destroyed) socket.write(`${JSON.stringify(o)}\n`);
    };
    createInterface({ input: socket }).on('line', line => {
      let m: Message;
      try {
        m = JSON.parse(line) as Message;
      } catch {
        return say({ error: 'not JSON' });
      }
      const re = m.re;
      try {
        const sched = this.local.sched;
        if (m.op === 'submit') say({ re, id: this.local.submit(m.spec!).id });
        else if (m.op === 'wait') this.local.report(m.id!).then(view => say({ re, view }), e => say({ re, error: (e as Error).message }));
        else if (m.op === 'status') say({ re, view: sched.view(m.id!) });
        else if (m.op === 'explain') say({ re, lines: sched.explain(m.id!, Date.now()) });
        else if (m.op === 'cancel') say({ re, ok: (this.local.cancel(m.id!), true) });
        else if (m.op === 'hosts') say({ re, hosts: [...sched.hosts.values()].map(h => ({ name: h.spec.name, arch: h.spec.arch, cores: h.spec.cores, state: h.state, running: h.running.length, busy: sched.utilization(h.spec.name, Date.now()).share })) });
        else say({ re, error: `unknown op ${String(m.op)}` });
      } catch (e) {
        say({ re, error: (e as Error).message });
      }
    });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name: string): string => {
    const i = process.argv.indexOf(name);
    if (i < 0 || !process.argv[i + 1]) throw new Error(`${name} needs a value (node src/server.ts --socket PATH --config FILE)`);
    return process.argv[i + 1]!;
  };
  const config = ((await import(pathToFileURL(resolve(arg('--config'))).href)) as { default: LocalOptions }).default;
  const server = new Server(new Local(config), arg('--socket'));
  await server.listen();
  process.stderr.write(`gated: listening on ${arg('--socket')}\n`);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => void server.close().then(() => process.exit(0)));
}
