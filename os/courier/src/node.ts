// node.ts — a machine that runs processes for a home.
//
// A node asks the home for work, compiles the program for itself, and runs it. Each request of the process is a
// message to the home. Every message may be lost, repeated or late in either direction, so a node repeats one until it
// is answered, and each has a number by which the answer is known. The home makes repeating safe (home.ts).

import { Refused } from './home.ts';
import type { Admission, Home } from './home.ts';
import { identity, planStops } from './plan.ts';
import type { Guest } from '@go-go-golems/ctk-continuations';
import type { Open } from './engine.ts';
import { Process } from './process.ts';
import type { Request, Value } from './process.ts';
import { touches } from './services.ts';
import type { Answer, Call } from './services.ts';

/** what a node may ask: the home's methods, without the node's name, which the channel knows */
export type Message =
  | ['work', worker: string]
  | ['code', program: string]
  | ['request', process: string, generation: number, n: number, call: Call]
  | ['park', process: string, generation: number, image: Uint8Array, to: string]
  | ['save', process: string, generation: number, image: Uint8Array]
  | ['finish', process: string, generation: number, results: Value[] | null, trap: string | null];
export type Reply = { ok: unknown } | { refused: string } | { error: string };

/** the home's side of a channel to `node` */
export function receive(home: Home, node: string, message: Message): Reply {
  const [op, ...args] = message;
  if (!['work', 'code', 'request', 'park', 'save', 'finish'].includes(op)) return { error: `no operation ${op}` };
  try {
    const ok = op === 'code' ? home.code(args[0] as string) : (home[op] as (node: string, ...args: unknown[]) => unknown)(node, ...args);
    return { ok: ok ?? null };
  } catch (e) {
    return e instanceof Refused ? { refused: e.message } : { error: (e as Error).message };
  }
}

/** sends a message once; the promise may never settle */
export type Send = (message: Message) => Promise<Reply>;
/** an answer to every message: it is sent again after each `patience` milliseconds of silence */
export function persistent(send: Send, patience: number): (message: Message) => Promise<unknown> {
  return message => new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const attempt = () => {
      timer = setTimeout(attempt, patience);
      send(message).finally(() => clearTimeout(timer)).then(reply => {
        if ('ok' in reply) resolve(reply.ok);
        else reject('refused' in reply ? new Refused(reply.refused) : new Error(reply.error));
      }, reject); // a broken channel is an error: only silence is repeated into
    };
    attempt();
  });
}

export interface NodeOptions {
  open: Open;
  /** a name no other worker has had: an admission is this worker's alone */
  worker: string;
  /** whether to go on looking for work; asked between processes */
  more?: () => boolean;
  /** milliseconds between questions while there is none */
  idle?: number;
  /** send the home a copy every so many requests */
  saveEvery?: number;
  log?: (line: string) => void;
}

/** Run processes for the home until `more` says stop. */
export async function serve(ask: (message: Message) => Promise<unknown>, { open, worker, more = () => true, idle = 50, saveEvery = Infinity, log = () => {} }: NodeOptions): Promise<void> {
  const guests = new Map<string, Guest>();
  const compiled = async (program: string): Promise<Guest> => {
    if (!guests.has(program)) {
      const text = await ask(['code', program]) as string;
      if (identity(text) !== program) throw new Error(`the program received is not ${program}`);
      guests.set(program, planStops(text).lower());
    }
    return guests.get(program)!;
  };
  while (more()) {
    const job = await ask(['work', worker]) as Admission | null;
    if (!job) {
      await new Promise(done => setTimeout(done, idle));
      continue;
    }
    log(`${job.process}: admitted, generation ${job.generation}${job.image ? `, from ${job.image.length} bytes` : ', at its entry'}`);
    try {
      await run(ask, job, compiled, open, saveEvery, log);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      log(`${job.process}: ${e.message}`); // it is someone else's now
    }
  }
}

/** the request with the guest's bytes it names */
function outgoing(p: Process, { op, args }: Request): Call {
  const range = touches[op]?.sends?.(args as number[]);
  return { op, args: [...args], data: range ? p.read(...range) : new Uint8Array(0) };
}

async function run(ask: (message: Message) => Promise<unknown>, job: Admission, compiled: (program: string) => Promise<Guest>, open: Open, saveEvery: number, log: (line: string) => void): Promise<void> {
  const { process, generation } = job;
  let p: Process | undefined;
  try {
    const guest = await compiled(job.program);
    p = job.image ? Process.thaw(guest, open, job.image) : Process.start(guest, open, job.entry, job.args);
    for (let k = 1; p.request; k++) {
      const request: Request = p.request;
      const { answer, move } = await ask(['request', process, generation, request.n, outgoing(p, request)]) as { answer: Answer; move?: string };
      if (move !== undefined) {
        // it leaves still waiting for this request: where it arrives, it asks again and hears the same answer
        const image = p.freeze();
        await ask(['park', process, generation, image, move]);
        log(`${process}: request ${request.n} (${request.op}), then to ${move} in ${image.length} bytes`);
        return;
      }
      const to = touches[request.op]?.fills?.(request.args as number[]);
      if (answer.data?.length && to !== undefined) p.write(to, answer.data);
      p.reply(answer.results);
      if (p.request && k % saveEvery === 0) await ask(['save', process, generation, p.image()]);
    }
    await ask(['finish', process, generation, p.results, null]);
    log(`${process}: finished`);
  } catch (e) {
    if (e instanceof Refused) throw e;
    // the guest trapped, or cannot run here: either way this run is over, and the home should know why
    await ask(['finish', process, generation, null, (e as Error).message]);
    log(`${process}: ${(e as Error).message}`);
  } finally {
    p?.close();
  }
}
