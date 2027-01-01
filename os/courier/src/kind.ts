// kind.ts — what a home and its workers must know about the programs they run. Everything else in home.ts and node.ts
// holds for any program that stops at numbered requests and is bytes while it waits. Courier's own are compiled.
import type { Guest } from '@go-go-golems/ctk-continuations';
import type { Open } from './engine.ts';
import { decode } from './image.ts';
import { planStops } from './plan.ts';
import { Process } from './process.ts';
import type { Request, Value } from './process.ts';
import { deliver, outgoing } from './replay.ts';
import { services } from './services.ts';
import type { Answer, Call } from './services.ts';

/** a run of a program that has stopped: at a request, or for good */
export interface Stopped {
  readonly request: Request | null;
  readonly results: Value[] | null;
  image(): Uint8Array;
  /** the image, and the end of this object */
  freeze(): Uint8Array;
  close(): void;
}
export interface Kind<P extends Stopped = any> {
  /** Throws if the text is not a program of this kind. */
  check(program: string): void;
  /** Where an image of this program started, and the request it waits for. Throws if it is not one. */
  waits(program: string, image: Uint8Array): { entry: string; n: number };
  start(program: string, entry: string, args: readonly Value[]): P;
  thaw(program: string, image: Uint8Array): P;
  /** the request as it goes to the home, and what the home answered as it comes back */
  outgoing(p: P, request: Request): Call;
  deliver(p: P, request: Request, answer: Answer): void;
}

/** programs in Mid, run by `open`. A home needs no engine: it only checks. */
export function compiled(open?: Open): Kind<Process> {
  const guests = new Map<string, Guest>();
  const guest = (program: string): Guest => {
    let g = guests.get(program);
    if (!g) guests.set(program, (g = planStops(program, services).lower()));
    return g;
  };
  const engine: Open = program => {
    if (!open) throw new Error('a home runs nothing');
    return open(program);
  };
  return {
    check: program => void planStops(program, services),
    waits: (program, image) => decode(guest(program), image),
    start: (program, entry, args) => Process.start(guest(program), engine, entry, args),
    thaw: (program, image) => Process.thaw(guest(program), engine, image),
    outgoing, deliver,
  };
}
