// No home or channel belongs to this module. An unrecorded request stops here.
import { planStops } from '@go-go-golems/ctk-continuations';
import type { Guest } from '@go-go-golems/ctk-continuations';
import { Process, decode, deliver, outgoing, pack, services, web } from '@go-go-golems/ctk-courier/replay';
import type { Answer, Call, Decision, Handle, Value } from '@go-go-golems/ctk-courier';

type Start = Extract<Decision, { t: 'spawn' }>;
type Event = Exclude<Decision, Start>;
type Perform = Extract<Event, { t: 'perform' }>;
export interface Recording { start: Start; id: string; events: Event[] }
interface Owner { node: string; worker: string; generation: number }
export interface Stop {
  n: number;
  image: Uint8Array;
  call: Call;
  answer?: Answer;
  owner?: Owner;
  saved?: 'park' | 'save';
}
export interface Run {
  stops: Stop[];
  results?: Value[];
  reason?: string;
  fork?: number;
}

/** The owner at the original decision, independent of which worker replayed it later. */
function index({ start, events }: Recording) {
  const replies = new Map<number, { row: Perform; owner: Owner }>();
  const saved = new Map<number, Extract<Event, { t: 'park' | 'save' }>[]>();
  let node = start.node, generation = 0, worker = '';
  let finish: Extract<Event, { t: 'finish' }> | undefined;
  for (const row of events) {
    switch (row.t) {
      case 'admit': worker = row.worker; generation++; break;
      case 'perform': replies.set(row.n, { row, owner: { node, worker, generation } }); break;
      case 'park': case 'save':
        if (row.t === 'park') node = row.to;
        if (!saved.has(row.n)) saved.set(row.n, []);
        saved.get(row.n)!.push(row);
        break;
      case 'offer': case 'recover': node = row.to; break;
      case 'finish': finish = row; break;
    }
  }
  return { replies, saved, finish };
}

export class Trace {
  readonly guest: Guest;
  readonly original: Run;
  private readonly log: ReturnType<typeof index>;

  constructor(recording: Recording) {
    const { start, id } = recording;
    this.log = index(recording);
    this.guest = planStops(start.program, { identify: () => id, requests: services }).lower();
    this.original = this.run(Process.start(this.guest, web, start.entry, start.args), []);
  }

  /** Resume just before a recorded reply. A fork overrides that reply once. */
  resume(n: number, replacement?: number): Run {
    const stop = this.original.stops[n - 1];
    if (!stop?.answer) throw Error('Select a recorded reply');
    let answer: Answer | undefined;
    if (replacement !== undefined) {
      if (stop.call.op === 'os.ask' && Number.isInteger(replacement) && (replacement | 0) === replacement) {
        answer = { results: [replacement] };
      } else if (stop.call.op === 'os.read' && replacement === 0 && stop.answer.data?.length) {
        answer = { results: [0], data: new Uint8Array() };
      } else {
        throw Error('Supply a signed i32 to os.ask or end a successful read with zero bytes');
      }
    }
    return this.run(Process.thaw(this.guest, web, stop.image), this.original.stops.slice(0, n - 1), answer);
  }

  private run(p: Process, stops: Stop[], override?: Answer): Run {
    const fork = override ? stops.length + 1 : undefined;
    const halt = (reason: string): Run => ({ stops, reason, fork });
    try {
      while (p.request) {
        const request = p.request, { n } = request;
        const stop: Stop = { n, image: p.image(), call: outgoing(p, request) };
        stops.push(stop);
        // An image is canonical logical data. Check every saved copy, including a
        // save immediately followed by a migration at the same pending call.
        if (!fork) for (const saved of this.log.saved.get(n) ?? []) {
          if (saved.image.length !== stop.image.length || saved.image.some((b, i) => b !== stop.image[i]))
            return halt(`Saved state differs at request ${n}`);
          stop.saved = saved.t;
          stop.image = saved.image;
        }
        const entry = this.log.replies.get(n);
        if (!entry) return halt(`No recorded reply for request ${n}`);
        if (pack(entry.row.call) !== pack(stop.call)) return halt(`Request ${n} differs from the recording`);
        if (!fork) stop.owner = entry.owner;
        stop.answer = override ?? entry.row.answer;
        override = undefined;
        deliver(p, request, stop.answer);
      }
      if (!fork) {
        if (stops.length !== this.log.replies.size) return halt('Replay ended before the last recorded request');
        if (!this.log.finish) return halt('No recorded finish');
        if (pack(this.log.finish.results) !== pack(p.results)) return halt('Result differs from the recording');
      }
      return { stops, results: p.results!, fork };
    } catch (error) {
      return halt((error as Error).message);
    } finally {
      p.close();
    }
  }

  /** Inspect state before the selected reply. Guest memory is expanded only for this stop. */
  inspect(run: Run, n: number) {
    const handles = new Map<number, Handle>();
    let output = '';
    for (const stop of run.stops) {
      if (stop.n === n) {
        return { state: decode(this.guest, stop.image), handles, output };
      }
      output += stop.answer?.print ?? '';
      for (const [fd, handle] of Object.entries(stop.answer?.handles ?? {})) {
        if (handle) handles.set(Number(fd), handle);
        else handles.delete(Number(fd));
      }
    }
    throw Error('Select a request from this run');
  }
}
