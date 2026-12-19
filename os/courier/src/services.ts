// services.ts — the requests a home can perform: files to read, and a console.
//
// A service computes an answer and a description of what it changed. The home records both before anything leaves it
// (home.ts), so a service must not act on the outside itself.

import type { RequestType } from '@go-go-golems/ctk-continuations';
import type { Value } from './process.ts';

export const services: RequestType[] = [
  { module: 'os', name: 'suspend', params: [], results: [] },
  { module: 'os', name: 'ask', params: ['i32'], results: ['i32'] },
  { module: 'os', name: 'putc', params: ['i32'], results: [] },
  { module: 'os', name: 'open', params: ['i32', 'i32'], results: ['i32'] },
  { module: 'os', name: 'read', params: ['i32', 'i32', 'i32'], results: ['i32'] },
  { module: 'os', name: 'write', params: ['i32', 'i32', 'i32'], results: ['i32'] },
  { module: 'os', name: 'close', params: ['i32'], results: ['i32'] },
];

export interface Call {
  op: string;
  args: readonly Value[];
  /** the guest's bytes the request names (`touches`) */
  data: Uint8Array;
}
/** an open file of a process: its content is named by the path, which the home's files never change */
export interface Handle {
  right: 'read';
  path: string;
  at: number;
}
export interface Answer {
  results: Value[];
  /** bytes for the guest's memory, where the request says */
  data?: Uint8Array;
  /** what it added to the console */
  print?: string;
  /** the handles it changed; null for one it closed */
  handles?: Record<number, Handle | null>;
}
export type Files = Readonly<Record<string, Uint8Array>>;

/** the guest memory each request names: bytes that leave with it, and where its answer's bytes go */
export const touches: Readonly<Record<string, { sends?: (args: readonly number[]) => [at: number, length: number]; fills?: (args: readonly number[]) => number }>> = {
  'os.open': { sends: ([path, length]) => [path, length] },
  'os.read': { fills: ([, to]) => to },
  'os.write': { sends: ([, from, length]) => [from, length] },
};

const ERR = { ENOENT: -2, EBADF: -9, ENOSYS: -38 };

/** Perform a request of a process that holds these handles. 1 and 2 are the console, as in Chapter 16. */
export function perform({ op, args, data }: Call, handles: Readonly<Record<number, Handle>>, files: Files): Answer {
  const [a, , length] = args as number[];
  const open = handles[a];
  switch (op) {
    case 'os.putc': return { results: [], print: String.fromCharCode(a & 255) };
    case 'os.open': {
      const path = new TextDecoder().decode(data);
      if (!Object.hasOwn(files, path)) return { results: [ERR.ENOENT] };
      let h = 3;
      while (handles[h]) h++;
      return { results: [h], handles: { [h]: { right: 'read', path, at: 0 } } };
    }
    case 'os.read': {
      if (open?.right !== 'read') return { results: [ERR.EBADF] };
      const part = files[open.path].slice(open.at, open.at + Math.max(0, length));
      return { results: [part.length], data: part, handles: { [a]: { ...open, at: open.at + part.length } } };
    }
    case 'os.write': return a === 1 || a === 2 ? { results: [data.length], print: new TextDecoder().decode(data) } : { results: [ERR.EBADF] };
    case 'os.close': return open ? { results: [0], handles: { [a]: null } } : { results: [ERR.EBADF] };
    // the examples' own: a stop that only passes time, and a question whose answer the home makes up
    case 'os.suspend': return { results: [] };
    case 'os.ask': return { results: [(a * 10) | 0] };
  }
  return { results: [ERR.ENOSYS] };
}
