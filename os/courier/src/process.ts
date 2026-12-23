// process.ts — one run of a guest: it computes until it needs the outside, and then it is data.
//
// The driver owns the unfinished calls that are not on an engine's stack, outermost first. Entering the program runs
// it natively until a request or a result. A request leaves new frames, which join the others. A result belongs to the
// innermost waiting caller, which is entered with it, until no caller waits.

import { f32, f32bits, f64, f64bits } from '@go-go-golems/ctk-mid';
import type { NumType } from '@go-go-golems/ctk-mid';
import type { Engine, Open } from './engine.ts';
import { changedMemory, checkFrames, decode, encode, frameBytes } from './image.ts';
import type { Frame, State, Word } from './image.ts';
import { CHUNK, LANE, wordOf } from '@go-go-golems/ctk-continuations';
import type { Guest } from '@go-go-golems/ctk-continuations';
import { PAGE } from './plan.ts';

/** a number for i32, f32 and f64, a bigint for i64 */
export type Value = number | bigint;
export interface Request {
  /** 1 for the process's first request, then one more each time */
  readonly n: number;
  /** the import it called: `module.name` */
  readonly op: string;
  readonly args: readonly Value[];
}
export interface Counters {
  /** calls into the engine that ran guest code */
  entries: number;
  /** times it stopped, and the frames written doing so */
  stops: number;
  frames: number;
}

const toWord = (t: NumType, v: Value): Word => t === 'f32' ? f32bits(v as number) | 0 : t === 'f64' ? BigInt.asIntN(64, f64bits(v as number)) : v;
const toValue = (t: NumType, w: Word): Value => t === 'f32' ? f32((w as number) >>> 0) : t === 'f64' ? f64(BigInt.asUintN(64, w as bigint)) : w;

export class Process {
  private readonly guest: Guest;
  private engine: Engine | null;
  private readonly entry: Guest['manifest']['entries'][number];
  private frames: Frame[] = [];
  private args: Word[] = [];
  private n = 0;
  private retained = 0;
  private pop() {
    const frame = this.frames.pop();
    if (frame) this.retained -= frameBytes(frame.site);
    return frame;
  }
  /** what it waits for, or null */
  request: Request | null = null;
  /** what its entry returned, or null */
  results: Value[] | null = null;
  readonly counters: Counters = { entries: 0, stops: 0, frames: 0 };

  private constructor(guest: Guest, open: Open, entry: string) {
    this.guest = guest;
    const found = guest.manifest.entries.find(e => e.name === entry);
    if (!found) throw new Error(`no export ${entry}`);
    this.entry = found;
    this.engine = open(guest.program);
  }

  /** Run an export of the guest, on a fresh engine, until its first request or its result. */
  static start(guest: Guest, open: Open, entry: string, args: readonly Value[] = []): Process {
    const p = new Process(guest, open, entry);
    try {
      if (args.length !== p.entry.params.length) throw new Error(`${entry} takes ${p.entry.params.length} arguments, not ${args.length}`);
      p.run(`start:${entry}`, args.map((v, i) => toWord(p.entry.params[i], v)), p.entry.params, p.entry.results);
      return p;
    } catch (error) {
      p.close();
      throw error;
    }
  }

  /** Continue from an image, on a fresh engine. It waits for the same request as the process that was frozen. */
  static thaw(guest: Guest, open: Open, image: Uint8Array): Process {
    const s = decode(guest, image);
    const p = new Process(guest, open, s.entry);
    try {
      p.retained = s.frames.reduce((n, f) => n + frameBytes(f.site), 0);
      Object.assign(p, { n: s.n, args: s.args, frames: s.frames });
      for (const [at, bytes] of changedMemory(guest, s.memory)) p.write(at, bytes, true);
      const types = guest.manifest.globals.map(g => wordOf(g.type));
      if (types.length) p.live().invoke('globals.set', s.globals, { params: types, results: [] });
      p.ask();
      return p;
    } catch (error) {
      p.close();
      throw error;
    }
  }

  private live(): Engine {
    if (!this.engine) throw new Error('this process has been frozen or closed');
    return this.engine;
  }
  private ask(): void {
    const { site } = this.frames[this.frames.length - 1];
    this.request = { n: this.n, op: site.op!, args: this.args.map((w, i) => toValue(site.sends[i], w)) };
  }

  /** enter the program, then each waiting caller with its callee's results, until a request or the end */
  private run(name: string, args: Word[], params: readonly NumType[], results: readonly NumType[]): void {
    const engine = this.live();
    this.request = null;
    for (;;) {
      this.counters.entries++;
      let packet: Word[];
      try {
        packet = engine.invoke(name, args, { params: params.map(wordOf), results: ['i32', ...results.map(wordOf)] }) as Word[];
        if (packet[0]) return this.collect(packet[0] as number);
      } catch (error) {
        this.close(); // a trap: the guest has no state to continue from
        throw error;
      }
      const words = packet.slice(1);
      const caller = this.pop();
      if (!caller) {
        this.results = words.map((w, i) => toValue(results[i], w));
        return;
      }
      [name, args, params, results] = this.after(caller, words);
    }
  }
  /** the entry that continues a frame's function once the call it waits in has `words` for results */
  private after({ site, values }: Frame, words: Word[]): [string, Word[], NumType[], NumType[]] {
    return [`resume:${site.name}`, [...values, ...words], [...site.keeps.map(k => k.type), ...site.takes], site.returns];
  }

  /** the frames a stop wrote, innermost first, join the callers that were waiting already */
  private collect(bytes: number): void {
    const { manifest } = this.guest;
    this.retained += bytes;
    checkFrames(this.retained);
    const view = this.live().snapshot(0, bytes);
    const fresh: Frame[] = [];
    for (let at = 0; at < bytes;) {
      const site = manifest.sites[view.getInt32(at, true)];
      const lane = (t: NumType): Word => {
        at += LANE;
        return wordOf(t) === 'i32' ? view.getInt32(at, true) : view.getBigInt64(at, true);
      };
      if (site.kind === 'request') this.args = site.sends.map(lane);
      fresh.push({ site, values: site.keeps.map(k => lane(k.type)) });
      at += LANE;
    }
    for (let i = fresh.length - 1; i >= 0; i--) this.frames.push(fresh[i]);
    this.counters.stops++;
    this.counters.frames += fresh.length;
    this.n++;
    this.ask();
  }

  /** Answer the request. The process runs on until its next one or its result. */
  reply(results: readonly Value[] = []): this {
    if (!this.request) throw new Error('this process waits for nothing');
    const frame = this.frames[this.frames.length - 1];
    if (results.length !== frame.site.takes.length) throw new Error(`${this.request.op} returns ${frame.site.takes.length} values, not ${results.length}`);
    this.live();
    this.pop();
    this.run(...this.after(frame, results.map((v, i) => toWord(frame.site.takes[i], v))));
    return this;
  }

  checkRange(at: number, length: number): number {
    const from = at >>> 0;
    if (!Number.isSafeInteger(length) || length < 0 || from + length > this.guest.memory.length) throw new RangeError(`${length} bytes at ${from} are outside the guest's memory`);
    return from;
  }
  /** Copy bytes out of the guest's memory, while it waits. */
  read(at: number, length: number): Uint8Array {
    const view = this.live().snapshot(this.guest.base + this.checkRange(at, length), length);
    return new Uint8Array(view.buffer, view.byteOffset, length);
  }
  /** Copy bytes into the guest's memory, while it waits. */
  write(at: number, bytes: Uint8Array, thawing = false): void {
    if (!thawing && !this.request) throw new Error('memory can be written only while the process waits');
    const from = this.checkRange(at, bytes.length);
    const params = ['i32', 'i32', ...Array<'i64'>(CHUNK / LANE).fill('i64')] as const;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      const part = new Uint8Array(CHUNK);
      part.set(bytes.subarray(i, i + CHUNK));
      const words = [...new BigInt64Array(part.buffer)];
      this.live().invoke('memory.set', [(from + i) | 0, Math.min(CHUNK, bytes.length - i), ...words] as never, { params: params as never, results: [] });
    }
  }

  private state(): State {
    if (!this.request) throw new Error('only a waiting process has an image');
    const { manifest } = this.guest;
    const types = manifest.globals.map(g => wordOf(g.type));
    return {
      entry: this.entry.name, n: this.n, args: this.args, frames: this.frames,
      globals: types.length ? this.live().invoke('globals.get', [], { params: [], results: types }) as Word[] : [],
      memory: this.read(0, manifest.pages * PAGE),
    };
  }
  /** A copy of the process as an image. The process goes on: for checkpoints and inspection. */
  image(): Uint8Array {
    return encode(this.guest, this.state());
  }
  /** Turn the process into an image and end it here. Every later use of this object is an error. */
  freeze(): Uint8Array {
    const image = this.image();
    this.close();
    return image;
  }
  close(): void {
    this.engine?.close();
    this.engine = null;
    this.request = null;
  }
}
