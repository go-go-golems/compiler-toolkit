// home.ts — who may run a process, and what its requests did.
//
// The home keeps one record per process. A process is parked, with its image and the node it waits for; or running,
// under a worker and a generation; or done. Being admitted is the only decision between two workers: before it, no
// guest code can have run, so the destination may still change; after it, every other worker is refused. The worker
// that won may ask again, and hears the same answer.
//
// A request carries the generation it was admitted with, and its number. The home refuses another generation, performs
// the next number once, and repeats the recorded answer of an earlier one. It keeps the answers since the last image:
// a process whose worker died is continued from that image and hears them again, so nothing happens twice.
//
// Some requests are answered from outside: a question to a person. The home writes the question down and the worker
// parks the process. It is offered to nobody until `reply` records the answer, and the next worker hears it as a replay.
//
// Every method computes a record, appends it to the store, and only then changes the state and answers.

import type { Handle, Answer, Call, Files } from './services.ts';
import { perform } from './services.ts';
import type { Value } from './process.ts';
import { createHash, randomUUID } from 'node:crypto';
import { Refused, requireOwner } from './authority.ts';
import type { Worker } from './authority.ts';
import type { Scheduler } from './scheduler.ts';
import { compiled } from './kind.ts';
import type { Kind } from './kind.ts';
import { identity } from './plan.ts';
import { openStore } from './store.ts';
import type { Store } from './store.ts';
import { pack } from './wire.ts';

export interface Spawn {
  process: string;
  /** the program's text (StopPlan.text) */
  program: string;
  entry: string;
  args?: Value[];
  /** the node that is to run it */
  node: string;
}
interface Performed {
  call: Call;
  answer: Answer;
  move?: string;
}
interface Record_ {
  incarnation: string;
  revision: number;
  replayThrough: number;
  program: string;
  entry: string;
  args: Value[];
  state: 'parked' | 'running' | 'done';
  /** parked: the node it waits for; running: the node it runs on */
  node: string;
  /** the node that parked it, which may send it elsewhere until it is admitted */
  from: string | null;
  worker: string | null;
  /** one more at every admission: names the current owner */
  generation: number;
  /** null: it has not been moved or saved, and starts at its entry */
  image: Uint8Array | null;
  /** Request awaited by image. Answers before it have been discarded. */
  checkpoint: number;
  /** Identity of a retired worker, for late acknowledgements. */
  left?: Worker & { generation: number };
  admittedImage: Uint8Array | null;
  /** the last request performed */
  n: number;
  /** the requests performed since the image was made, and the one the image waits for if it was */
  performed: Record<number, Performed>;
  /** the questions it has asked so far: requests that only `reply` can answer */
  asked: number;
  /** the one that has no answer yet */
  open: { id: number; n: number; call: Call } | null;
  handles: Record<number, Handle>;
  output: string;
  results: Value[] | null;
  trap: string | null;
}
export type ProcessInfo = Pick<Record_, 'incarnation' | 'revision' | 'replayThrough' | 'state' | 'node' | 'worker' | 'generation' | 'n' | 'output' | 'results' | 'trap'> & { process: string; image: number };

/** what a worker receives when it is admitted: an image, or the entry to start at */
export interface Offer {
  process: string;
  incarnation: string;
  revision: number;
}
export interface Admission {
  replayThrough: number;
  incarnation: string;
  process: string;
  generation: number;
  /** the name of the program; its text is asked for with `code` */
  program: string;
  entry: string;
  args: Value[];
  image: Uint8Array | null;
}
export type Decision =
  | ({ t: 'spawn'; incarnation: string; files: string } & Required<Spawn>)
  | { t: 'admit'; process: string; worker: string }
  | { t: 'perform'; process: string; n: number; call: Call; answer: Answer; move?: string }
  | { t: 'ask'; process: string; n: number; call: Call }
  | { t: 'park'; process: string; image: Uint8Array; n: number; to: string }
  | { t: 'save'; process: string; image: Uint8Array; n: number }
  | { t: 'offer'; process: string; to: string }
  | { t: 'update'; process: string; program: string; image: Uint8Array; n: number }
  | { t: 'finish'; process: string; results: Value[] | null; trap: string | null }
  | { t: 'recover'; process: string; to: string };

export interface HomeOptions {
  files?: Files;
  store?: Store;
  scheduler?: Scheduler;
  /** the node a process should run on after its request `n`. Recorded with the first decision */
  place?: (process: string, n: number) => string | undefined;
  /** the programs it keeps (compiled ones) */
  kind?: Kind;
  /** what a request does (services.ts). null: the answer comes from outside, by `reply` */
  perform?: (call: Call, handles: Readonly<Record<number, Handle>>, files: Files) => Answer | null;
}

export class Home {
  private readonly files: Files;
  private readonly store: Store;
  private readonly scheduler?: Scheduler;
  private readonly kind: Kind;
  private readonly perform: NonNullable<HomeOptions['perform']>;
  private readonly fileIdentity: string;
  private readonly place: NonNullable<HomeOptions['place']>;
  private readonly processes = new Map<string, Record_>();
  private readonly programs = new Map<string, string>();

  constructor({ files = {}, store, scheduler, place = () => undefined, kind = compiled(), perform: performs = perform }: HomeOptions = {}, records: readonly object[] = []) {
    this.kind = kind;
    this.perform = performs;
    this.files = Object.fromEntries(Object.keys(files).sort().map(name => [name, Uint8Array.from(files[name])]));
    this.fileIdentity = identity(pack(Object.entries(this.files).map(([path, bytes]) =>
      [path, createHash('sha256').update(bytes).digest('hex')])));
    this.scheduler = scheduler;
    this.store = store ?? openStore(':memory:').store;
    this.place = place;
    for (const r of records) this.apply(r as Decision);
  }
  /** A home whose decisions survive it: what the store at `path` says, and from now on more of it. */
  static open(path: string, options: Omit<HomeOptions, 'store'> = {}): Home {
    const { records, store } = openStore(path);
    try {
      const home = new Home({ ...options, store }, records);
      for (const p of home.describe()) if (p.state === 'running') home.recover(p.process, p.node, p.generation);
      home.reconcile();
      return home;
    } catch (error) {
      store.close();
      throw error;
    }
  }
  close(): void {
    this.store.close();
  }

  // ---------------------------------------------------------------- for the operator
  spawn({ process, program, entry, args = [], node }: Spawn): void {
    if (this.processes.has(process)) throw new Error(`there is a process ${process} already`);
    this.kind.check(program);
    this.commit({ t: 'spawn', process, program, entry, args, node: this.destination(node), incarnation: randomUUID(), files: this.fileIdentity });
  }
  /** The worker of a running process is gone, or will never be heard again: continue it on `to` from its last image. */
  recover(process: string, to: string, generation: number): void {
    const p = this.get(process);
    if (p.state !== 'running' || generation !== p.generation) return;
    this.commit({ t: 'recover', process, to: this.destination(to) });
  }
  private destination(node: string) { return this.scheduler?.destination(node) ?? node; }
  arrive(owner: Worker) {
    if (!this.scheduler) throw new Error('arrival needs a scheduler');
    this.scheduler.arrive(owner);
    this.reconcile();
  }
  depart(owner: Worker) {
    if (!this.scheduler) throw new Error('departure needs a scheduler');
    if (this.scheduler.depart(owner)) this.reconcile();
  }
  private reconcile() {
    if (!this.scheduler) return;
    for (const p of this.describe()) {
      // A replacement may arrive before the old channel reports its departure.
      if (p.state === 'running' && p.worker !== null && !this.scheduler.accepts({ node: p.node, worker: p.worker }))
        this.recover(p.process, p.node, p.generation);
      else if (p.state === 'parked')
        this.offer(p.node, p.process, p.revision, this.destination(p.node));
    }
  }
  /** what is known of each process; nothing changes */
  describe(): ProcessInfo[] {
    return [...this.processes].map(([process, { incarnation, revision, replayThrough, state, node, worker, generation, n, output, results, trap, image }]) =>
      ({ process, incarnation, revision, replayThrough, state, node, worker, generation, n, output, results: results?.slice() ?? null, trap, image: image?.length ?? 0 }));
  }

  // ---------------------------------------------------------------- for nodes: `node` is who the channel says asks
  /** Passive discovery. An offer can be redirected before anyone is admitted. */
  work(node: string): Offer | null {
    if (this.scheduler && !this.scheduler.has(node)) return null;
    for (const [process, p] of this.processes)
      if (p.state === 'parked' && !p.open && p.node === node) return { process, incarnation: p.incarnation, revision: p.revision };
    return null;
  }
  admit({ node, worker }: Worker, { process, incarnation, revision }: Offer): Admission | null {
    const p = this.get(process);
    if (this.scheduler && !this.scheduler.accepts({ node, worker })) return null;
    if (p.node !== node || p.incarnation !== incarnation || p.revision !== revision) return null;
    if (p.state === 'parked') {
      if (p.open) return null;
      if ([...this.processes.values()].some(q => q.node === node && q.worker === worker && q.state === 'running')) return null;
      this.commit({ t: 'admit', process, worker });
    }
    if (p.state !== 'running' || p.worker !== worker) return null;
    return { process, incarnation, generation: p.generation, replayThrough: p.replayThrough,
      program: p.program, entry: p.entry, args: p.args.slice(), image: p.admittedImage?.slice() ?? null };
  }
  /** A detached checkpoint and its committed answers for an offline inspection. */
  history(process: string) {
    const p = this.get(process);
    return structuredClone({ image: p.image, performed: p.performed, through: p.n });
  }
  /** the text of a program, by its name */
  code(program: string): string {
    const text = this.programs.get(program);
    if (text === undefined) throw new Refused(`no program ${program}`);
    return text;
  }
  /** The questions that wait for an answer from outside. `id` counts the questions of a process. */
  questions(): { process: string; id: number; call: Call }[] {
    return [...this.processes].flatMap(([process, { open }]) => open ? [{ process, id: open.id, call: structuredClone(open.call) }] : []);
  }
  /** Answer question `id`. The first answer counts: a second one is refused, and one to a question that an update took
   * back. */
  reply(process: string, id: number, answer: Answer): void {
    const { open } = this.get(process);
    if (open?.id !== id) throw new Refused(`${process} does not wait for an answer to question ${id}`);
    this.commit({ t: 'perform', process, n: open.n, call: open.call, answer });
  }
  /** Continue a process as another program, a new version of its own perhaps. `image` is of that program and waits for
   * the process's next request. Whoever makes it vouches that it continues the same work: it has heard the answers
   * recorded so far. An open question is taken back, and the next worker asks what the new program asks. Refused while a
   * worker has the process. */
  update(process: string, program: string, image: Uint8Array): void {
    const p = this.get(process);
    if (p.state !== 'parked') throw new Refused(`${process} is ${p.state}`);
    const { entry, n } = this.kind.waits(program, image);
    if (entry !== p.entry || n !== p.n + 1) throw new Refused(`the image waits for request ${n} of ${entry}`);
    this.commit({ t: 'update', process, program, image, n });
  }
  /** Perform request `n` of a process, or repeat the answer it got. `move`: continue on that node instead. No answer:
   * it comes from outside, and until then the process is to be parked. */
  request(owner: Worker, process: string, generation: number, n: number, call: Call): { answer?: Answer; move?: string } {
    const p = this.owned(owner, process, generation);
    const before = p.performed[n] ?? (p.open?.n === n ? p.open : undefined);
    if (!before) {
      if (n !== p.n + 1) throw new Refused(`request ${n} of ${process} is not its next one, ${p.n + 1}`);
      const answer = this.perform(call, p.handles, this.files);
      this.commit(answer ? { t: 'perform', process, n, call, answer, move: this.place(process, n) } : { t: 'ask', process, n, call });
    } else if (pack(before.call) !== pack(call)) {
      // the same program from the same image asks the same: anything else is not this process
      const reason = `request ${n} of ${process} was ${before.call.op}, and is now ${call.op} or has other arguments`;
      // While catching up, a different call means this computation cannot replay its committed history.
      if (n <= p.replayThrough) this.finish(owner, process, generation, null, reason);
      throw new Refused(reason);
    }
    if (p.open?.n === n) return {};
    const { answer, move } = p.performed[n];
    return { answer: structuredClone(answer), ...(n > p.replayThrough && move !== undefined && move !== owner.node ? { move } : {}) };
  }
  /** The worker has stopped the process for good here, and hands its image to `to` ('': it only waits). */
  park(owner: Worker, process: string, generation: number, image: Uint8Array, to: string): void {
    const p = this.get(process);
    if (p.left?.generation === generation && p.left.node === owner.node && p.left.worker === owner.worker) return; // said before
    this.owned(owner, process, generation);
    const n = this.waiting(process, p, image);
    if (n < p.checkpoint) throw new Refused(`the image precedes checkpoint ${p.checkpoint} of ${process}`);
    this.commit({ t: 'park', process, image, n, to: this.destination(to || owner.node) });
  }
  /** A copy of the running process, to continue from should its worker die. It also ends the need for older answers. */
  save(owner: Worker, process: string, generation: number, image: Uint8Array): void {
    const p = this.owned(owner, process, generation);
    const n = this.waiting(process, p, image);
    if (n <= p.checkpoint) return;
    this.commit({ t: 'save', process, image, n });
  }
  /** the request an image of this process waits for */
  private waiting(process: string, p: Record_, image: Uint8Array): number {
    let n: number;
    try {
      const state = this.kind.waits(this.code(p.program), image);
      if (state.entry !== p.entry) throw new Refused('the image is of another entry');
      n = state.n;
    } catch (error) {
      throw new Refused((error as Error).message);
    }
    // A late duplicate save can be older than the last request. It needs no new record.
    if (n > p.checkpoint && n !== p.n && n !== p.n + 1) throw new Refused(`the image waits for request ${n}, and ${process} has made ${p.n}`);
    return n;
  }
  /** Send a process that nobody has been admitted to somewhere else: back, if it is the node that parked it. */
  offer(node: string, process: string, revision: number, to: string): void {
    const p = this.get(process);
    if (p.revision !== revision || p.state !== 'parked' || (node !== p.node && node !== p.from)) throw new Refused(`${process} is ${p.state} on ${p.node}`);
    if (p.node !== to) this.commit({ t: 'offer', process, to });
  }
  /** The process has returned, or trapped. */
  finish(owner: Worker, process: string, generation: number, results: Value[] | null, trap: string | null = null): void {
    const p = this.get(process);
    if (p.state === 'done' && p.generation === generation && p.left?.node === owner.node && p.left.worker === owner.worker) return; // said before
    this.owned(owner, process, generation);
    this.commit({ t: 'finish', process, results, trap });
  }

  // ---------------------------------------------------------------- the record
  private get(process: string): Record_ {
    const p = this.processes.get(process);
    if (!p) throw new Refused(`no process ${process}`);
    return p;
  }
  /** the process, if this caller is its present owner */
  private owned(owner: Worker, process: string, generation: number): Record_ {
    const p = this.get(process);
    requireOwner(process, p, owner, generation);
    return p;
  }
  private commit(change: Decision): void {
    const record = structuredClone(change);
    this.store.append(record);
    this.apply(record);
  }
  /** the only place the state changes: what a store holds is enough to make it again */
  private apply(c: Decision): void {
    if (c.t === 'spawn') {
      if (c.files !== this.fileIdentity) throw new Error('the file set changed since spawn');
      const program = identity(c.program);
      this.programs.set(program, c.program);
      this.processes.set(c.process, {
        incarnation: c.incarnation, revision: 1, replayThrough: 0, program, entry: c.entry, args: c.args, state: 'parked', node: c.node, from: null, worker: null, generation: 0,
        image: null, checkpoint: 0, admittedImage: null, n: 0, performed: {}, asked: 0, open: null, handles: {}, output: '', results: null, trap: null,
      });
      return;
    }
    const p = this.get(c.process);
    switch (c.t) {
      case 'admit':
        Object.assign(p, { state: 'running', replayThrough: p.n, admittedImage: p.image, worker: c.worker, generation: p.generation + 1 });
        break;
      case 'ask':
        p.open = { id: ++p.asked, n: c.n, call: c.call };
        break;
      case 'perform':
        p.open = null;
        p.n = c.n;
        p.performed[c.n] = { call: c.call, answer: c.answer, move: c.move };
        p.output += c.answer.print ?? '';
        for (const [h, handle] of Object.entries(c.answer.handles ?? {})) if (handle) p.handles[Number(h)] = handle; else delete p.handles[Number(h)];
        break;
      case 'park':
      case 'save':
        // Rebuilding a journal must also preserve the furthest checkpoint.
        if (c.n > p.checkpoint) {
          for (const n of Object.keys(p.performed)) if (Number(n) < c.n) delete p.performed[Number(n)];
          p.image = c.image;
          p.checkpoint = c.n;
        }
        if (c.t === 'park') Object.assign(p, { revision: p.revision + 1, state: 'parked', from: p.node, node: c.to, worker: null, admittedImage: null, left: { generation: p.generation, node: p.node, worker: p.worker } });
        break;
      case 'offer':
        p.revision++;
        p.node = c.to;
        break;
      case 'update':
        this.programs.set(identity(c.program), c.program);
        Object.assign(p, { program: identity(c.program), revision: p.revision + 1, image: c.image, checkpoint: c.n, performed: {}, open: null });
        break;
      case 'recover':
        Object.assign(p, { revision: p.revision + 1, state: 'parked', admittedImage: null, from: null, node: c.to, worker: null });
        break;
      case 'finish':
        Object.assign(p, { state: 'done', admittedImage: null, left: { node: p.node, worker: p.worker, generation: p.generation }, worker: null, results: c.results, trap: c.trap, image: null, performed: {}, open: null });
    }
  }
}
