// node.ts — a machine that runs processes for a home.
//
// A node asks the home for work, compiles the program for itself, and runs it. Each request of the process is a
// message to the home. Every message may be lost, repeated or late in either direction, so a node repeats one until it
// is answered, and each has a number by which the answer is known. The home makes repeating safe (home.ts).

import { Refused } from './authority.ts';
import type { Worker } from './authority.ts';
import { pack } from './wire.ts';
import type { Admission, Home, Offer } from './home.ts';
import { identity, planStops } from './plan.ts';
import type { Guest } from '@go-go-golems/ctk-continuations';
import type { Open } from './engine.ts';
import { Process } from './process.ts';
import type { Request, Value } from './process.ts';
import { services, touches } from './services.ts';
import type { Answer, Call } from './services.ts';

/** what a node may ask: the home's methods, without the node's name, which the channel knows */
export type Message =
  | ['work']
  | ['admit', offer: Offer]
  | ['code', program: string]
  | ['request', process: string, generation: number, n: number, call: Call]
  | ['park', process: string, generation: number, image: Uint8Array, to: string]
  | ['save', process: string, generation: number, image: Uint8Array]
  | ['finish', process: string, generation: number, results: Value[] | null, trap: string | null];
export type Reply = { ok: unknown } | { refused: string } | { error: string };

/** the home's side of a channel to `node` */
export function receive(home: Home, owner: Worker, message: Message): Reply {
  try {
    switch (message[0]) {
      case 'work': return { ok: home.work(owner.node) };
      case 'admit': return { ok: home.admit(owner, message[1]) };
      case 'code': return { ok: home.code(message[1]) };
      case 'request': return { ok: home.request(owner, message[1], message[2], message[3], message[4]) };
      case 'park': home.park(owner, message[1], message[2], message[3], message[4]); break;
      case 'save': home.save(owner, message[1], message[2], message[3]); break;
      case 'finish': home.finish(owner, message[1], message[2], message[3], message[4]); break;
      default: return { error: 'unknown operation' };
    }
    return { ok: null };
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
  /** whether to go on looking for work; asked between processes */
  more?: () => boolean;
  /** milliseconds between questions while there is none */
  idle?: number;
  /** send the home a copy every so many requests */
  saveEvery?: number;
  log?: (line: string) => void;
}

/** Run processes for the home until `more` says stop. */
export async function serve(ask: (message: Message) => Promise<unknown>, { open, more = () => true, idle = 50, saveEvery = Infinity, log = () => {} }: NodeOptions): Promise<void> {
  const guests = new Map<string, Guest>();
  const compiled = async (program: string): Promise<Guest> => {
    if (!guests.has(program)) {
      const text = await ask(['code', program]) as string;
      if (identity(text) !== program) throw new Error(`the program received is not ${program}`);
      guests.set(program, planStops(text, services).lower());
    }
    return guests.get(program)!;
  };
  const started = new Map<string, number>();
  while (more()) {
    const offer = await ask(['work']) as Offer | null;
    const job = offer && await ask(['admit', offer]) as Admission | null;
    if (!job) {
      await new Promise(done => setTimeout(done, idle));
      continue;
    }
    if ((started.get(job.incarnation) ?? 0) >= job.generation) continue;
    started.set(job.incarnation, job.generation);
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
  if (op === 'os.read') p.checkRange(args[1] as number, args[2] as number);
  const range = touches[op]?.sends?.(args as number[]);
  return { op, args: [...args], data: range ? p.read(...range) : new Uint8Array(0) };
}

function deliver(p: Process, request: Request, answer: Answer) {
  const to = touches[request.op]?.fills?.(request.args as number[]);
  if (answer.data?.length && to !== undefined) p.write(to, answer.data);
  p.reply(answer.results);
}

/** No channel or service exists in this path. It returns a passive description. */
export function inspect(guest: Guest, open: Open, history: ReturnType<Home['history']>) {
  if (!history.image) throw new Error('inspection needs a saved image');
  const p = Process.thaw(guest, open, history.image);
  try {
    while (p.request && p.request.n <= history.through) {
      const record = history.performed[p.request.n];
      if (!record || pack(record.call) !== pack(outgoing(p, p.request))) throw new Error('recorded request differs');
      deliver(p, p.request, record.answer);
    }
    return { request: p.request, results: p.results };
  } finally {
    p.close();
  }
}

async function run(ask: (message: Message) => Promise<unknown>, job: Admission, compiled: (program: string) => Promise<Guest>, open: Open, saveEvery: number, log: (line: string) => void): Promise<void> {
  const { process, generation } = job;
  const guest = await compiled(job.program);
  const trap = async (error: unknown) => {
    const reason = (error as Error).message;
    await ask(['finish', process, generation, null, reason]);
    log(`${process}: ${reason}`);
  };
  let p: Process;
  try {
    p = job.image ? Process.thaw(guest, open, job.image) : Process.start(guest, open, job.entry, job.args);
  } catch (error) {
    return trap(error);
  }
  try {
    while (p.request) {
      const request: Request = p.request;
      let call: Call;
      try { call = outgoing(p, request); } catch (error) { return trap(error); }
      const { answer, move } = await ask(['request', process, generation, request.n, call]) as { answer: Answer; move?: string };
      if (move !== undefined) {
        const image = p.freeze();
        await ask(['park', process, generation, image, move]);
        log(`${process}: request ${request.n} (${request.op}), then to ${move} in ${image.length} bytes`);
        return;
      }
      try { deliver(p, request, answer); } catch (error) { return trap(error); }
      if (p.request && request.n >= job.replayThrough && request.n % saveEvery === 0)
        await ask(['save', process, generation, p.image()]);
    }
    await ask(['finish', process, generation, p.results, null]);
    log(`${process}: finished`);
  } finally {
    p.close();
  }
}
