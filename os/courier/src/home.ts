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
// Every method computes a record, appends it to the journal, and only then changes the state and answers.

import type { Handle, Answer, Call, Files } from './services.ts';
import { perform } from './services.ts';
import type { Value } from './process.ts';
import { identity } from './plan.ts';
import { openJournal } from './journal.ts';
import type { Journal } from './journal.ts';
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
}
interface Record_ {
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
  /** the last generation that gave the process up */
  left: number;
  /** the last request performed */
  n: number;
  /** the requests performed since the image was made, and the one the image waits for if it was */
  performed: Record<number, Performed>;
  handles: Record<number, Handle>;
  output: string;
  results: Value[] | null;
  trap: string | null;
}
export type ProcessInfo = Pick<Record_, 'state' | 'node' | 'worker' | 'generation' | 'n' | 'output' | 'results' | 'trap'> & { process: string; image: number };

/** what a worker receives when it is admitted: an image, or the entry to start at */
export interface Admission {
  process: string;
  generation: number;
  /** the name of the program; its text is asked for with `code` */
  program: string;
  entry: string;
  args: Value[];
  image: Uint8Array | null;
}
/** The process is not, or no longer, the caller's: it should leave it and ask for work. Any other error is about the
 * request itself, and asking again would not help. */
export class Refused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Refused';
  }
}

type Change =
  | ({ t: 'spawn' } & Required<Spawn>)
  | { t: 'admit'; process: string; worker: string }
  | { t: 'perform'; process: string; n: number; call: Call; answer: Answer }
  | { t: 'park'; process: string; image: Uint8Array; n: number; to: string }
  | { t: 'save'; process: string; image: Uint8Array; n: number }
  | { t: 'offer'; process: string; to: string }
  | { t: 'finish'; process: string; results: Value[] | null; trap: string | null }
  | { t: 'recover'; process: string; to: string };

export interface HomeOptions {
  files?: Files;
  journal?: Journal;
  /** the node a process should run on after its request `n`. Asked with every answer, so that a lost one loses no move */
  place?: (process: string, n: number) => string | undefined;
}

export class Home {
  private readonly files: Files;
  private readonly journal: Journal | null;
  private readonly place: NonNullable<HomeOptions['place']>;
  private readonly processes = new Map<string, Record_>();
  private readonly programs = new Map<string, string>();

  constructor({ files = {}, journal, place = () => undefined }: HomeOptions = {}, records: readonly object[] = []) {
    this.files = files;
    this.journal = journal ?? null;
    this.place = place;
    for (const r of records) this.apply(r as Change);
  }
  /** A home whose decisions survive it: what the journal at `path` says, and from now on more of it. */
  static open(path: string, options: Omit<HomeOptions, 'journal'> = {}): Home {
    const { records, journal } = openJournal(path);
    return new Home({ ...options, journal }, records);
  }
  close(): void {
    this.journal?.close();
  }

  // ---------------------------------------------------------------- for the operator
  spawn({ process, program, entry, args = [], node }: Spawn): void {
    if (this.processes.has(process)) throw new Error(`there is a process ${process} already`);
    this.commit({ t: 'spawn', process, program, entry, args, node });
  }
  /** The worker of a running process is gone, or will never be heard again: continue it on `to` from its last image. */
  recover(process: string, to: string): void {
    if (this.get(process).state !== 'running') throw new Error(`${process} is not running`);
    this.commit({ t: 'recover', process, to });
  }
  /** Only these nodes are left: what runs on another, or waits for it, goes to the first of them. Returns what moved. Ask
   * again from time to time: a process can be on its way to a node that has just gone. */
  relocate(alive: readonly string[]): string[] {
    const lost = [...this.processes].filter(([, p]) => p.state !== 'done' && !alive.includes(p.node));
    if (!alive.length) return [];
    for (const [process, p] of lost) this.commit({ t: p.state === 'running' ? 'recover' : 'offer', process, to: alive[0] });
    return lost.map(([process]) => process);
  }
  /** what is known of each process; nothing changes */
  describe(): ProcessInfo[] {
    return [...this.processes].map(([process, { state, node, worker, generation, n, output, results, trap, image }]) =>
      ({ process, state, node, worker, generation, n, output, results, trap, image: image?.length ?? 0 }));
  }

  // ---------------------------------------------------------------- for nodes: `node` is who the channel says asks
  /** A process for this worker: the one it holds, or one that waits for its node. Null when there is none. */
  work(node: string, worker: string): Admission | null {
    const all = [...this.processes];
    const mine = all.find(([, p]) => p.state === 'running' && p.worker === worker && p.node === node);
    const next = mine ?? all.find(([, p]) => p.state === 'parked' && p.node === node);
    if (!next) return null;
    const [process, p] = next;
    if (!mine) this.commit({ t: 'admit', process, worker });
    return { process, generation: p.generation, program: p.program, entry: p.entry, args: p.args, image: p.image };
  }
  /** the text of a program, by its name */
  code(program: string): string {
    const text = this.programs.get(program);
    if (text === undefined) throw new Error(`no program ${program}`);
    return text;
  }
  /** Perform request `n` of a process, or repeat the answer it got. `move`: continue on that node instead. */
  request(node: string, process: string, generation: number, n: number, call: Call): { answer: Answer; move?: string } {
    const p = this.owned(node, process, generation);
    const before = p.performed[n];
    if (!before) {
      if (n !== p.n + 1) throw new Error(`request ${n} of ${process} is not its next one, ${p.n + 1}`);
      this.commit({ t: 'perform', process, n, call, answer: perform(call, p.handles, this.files) });
    } else if (pack(before.call) !== pack(call)) {
      // the same program from the same image asks the same: anything else is not this process
      throw new Error(`request ${n} of ${process} was ${before.call.op}, and is now ${call.op} or has other arguments`);
    }
    const to = this.place(process, n);
    return { answer: p.performed[n].answer, ...(to !== undefined && to !== node ? { move: to } : {}) };
  }
  /** The worker has stopped the process for good here, and hands its image to `to`. */
  park(node: string, process: string, generation: number, image: Uint8Array, to: string): void {
    const p = this.get(process);
    if (p.left === generation) return; // said before
    this.owned(node, process, generation);
    this.commit({ t: 'park', process, image, n: this.waiting(process, p, image), to });
  }
  /** A copy of the running process, to continue from should its worker die. It also ends the need for older answers. */
  save(node: string, process: string, generation: number, image: Uint8Array): void {
    const p = this.owned(node, process, generation);
    this.commit({ t: 'save', process, image, n: this.waiting(process, p, image) });
  }
  /** The request an image of this process waits for: the next, or one whose answer is still here, which a recovered
   * process that is catching up may be at. */
  private waiting(process: string, p: Record_, image: Uint8Array): number {
    const { program, n } = JSON.parse(new TextDecoder().decode(image));
    if (program !== p.program) throw new Error(`the image is of another program than ${process}`);
    if (n !== p.n + 1 && !p.performed[n]) throw new Error(`the image waits for request ${n}, and ${process} has made ${p.n}`);
    return n;
  }
  /** Send a process that nobody has been admitted to somewhere else: back, if it is the node that parked it. */
  offer(node: string, process: string, to: string): void {
    const p = this.get(process);
    if (p.state !== 'parked' || (node !== p.node && node !== p.from)) throw new Refused(`${process} is ${p.state} on ${p.node}`);
    if (p.node !== to) this.commit({ t: 'offer', process, to });
  }
  /** The process has returned, or trapped. */
  finish(node: string, process: string, generation: number, results: Value[] | null, trap: string | null = null): void {
    const p = this.get(process);
    if (p.state === 'done' && p.generation === generation) return; // said before
    this.owned(node, process, generation);
    this.commit({ t: 'finish', process, results, trap });
  }

  // ---------------------------------------------------------------- the record
  private get(process: string): Record_ {
    const p = this.processes.get(process);
    if (!p) throw new Refused(`no process ${process}`);
    return p;
  }
  /** the process, if this caller is its present owner */
  private owned(node: string, process: string, generation: number): Record_ {
    const p = this.get(process);
    if (p.state !== 'running' || p.generation !== generation || p.node !== node)
      throw new Refused(`${process} is ${p.state}${p.state === 'done' ? '' : ` ${p.state === 'parked' ? 'for' : 'on'} ${p.node}`} in generation ${p.generation}, not yours (${generation} on ${node})`);
    return p;
  }
  private commit(change: Change): void {
    this.journal?.append(change);
    this.apply(change);
  }
  /** the only place the state changes: what a journal holds is enough to make it again */
  private apply(c: Change): void {
    if (c.t === 'spawn') {
      const program = identity(c.program);
      this.programs.set(program, c.program);
      this.processes.set(c.process, {
        program, entry: c.entry, args: c.args, state: 'parked', node: c.node, from: null, worker: null, generation: 0,
        image: null, left: 0, n: 0, performed: {}, handles: {}, output: '', results: null, trap: null,
      });
      return;
    }
    const p = this.get(c.process);
    switch (c.t) {
      case 'admit':
        Object.assign(p, { state: 'running', worker: c.worker, generation: p.generation + 1 });
        break;
      case 'perform':
        p.n = c.n;
        p.performed[c.n] = { call: c.call, answer: c.answer };
        p.output += c.answer.print ?? '';
        for (const [h, handle] of Object.entries(c.answer.handles ?? {})) if (handle) p.handles[Number(h)] = handle; else delete p.handles[Number(h)];
        break;
      case 'park':
      case 'save':
        for (const n of Object.keys(p.performed)) if (Number(n) < c.n) delete p.performed[Number(n)];
        p.image = c.image;
        if (c.t === 'park') Object.assign(p, { state: 'parked', from: p.node, node: c.to, worker: null, left: p.generation });
        break;
      case 'offer':
        p.node = c.to;
        break;
      case 'recover':
        Object.assign(p, { state: 'parked', from: null, node: c.to, worker: null });
        break;
      case 'finish':
        Object.assign(p, { state: 'done', worker: null, results: c.results, trap: c.trap, image: null, performed: {} });
    }
  }
}
