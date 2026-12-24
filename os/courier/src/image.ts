// image.ts — a stopped process as bytes, and back.
//
// An image holds what the rest of the computation needs and the program does not: the unfinished calls, outermost
// first, with the values each keeps; the request the process waits on, with its number; the mutable globals; and the
// 8-byte words of memory that differ from the program's own. It is JSON. An i64 is a decimal string, a float its bits.
//
// `decode` trusts nothing it reads. It also accepts one spelling only: what it returns, encoded again, is the input. An
// image that passes can be continued safely. It need not be a state the program ever reached: only whoever kept the
// exact bytes can vouch for that (home.ts).

import { AREA_PAGES, LANE, PAGE, wordOf } from '@go-go-golems/ctk-continuations';
import type { Guest, Site } from '@go-go-golems/ctk-continuations';
import { base64, unbase64 } from './wire.ts';
import type { NumType } from '@go-go-golems/ctk-mid';

export const FORMAT = 'courier/1';
/** an i32 as a signed number, an i64 as a signed bigint; floats as the integer with their bits */
export type Word = number | bigint;
export interface Frame {
  site: Site;
  /** the values the site keeps */
  values: Word[];
}
export interface State {
  /** the export the process started at */
  entry: string;
  /** the number of the request it waits on: 1 for its first */
  n: number;
  /** that request's arguments */
  args: Word[];
  /** outermost first; the last is the request's */
  frames: Frame[];
  globals: Word[];
  memory: Uint8Array;
}

/** An image that cannot be continued: `at` says where it is wrong. */
export class ImageError extends Error {
  readonly at: string;
  constructor(at: string, problem: string) {
    super(`image: ${at}: ${problem}`);
    this.name = 'ImageError';
    this.at = at;
  }
}

/** the words of memory that differ from the program's own, as [byte offset, bytes] */
export function changedMemory(guest: Guest, memory: Uint8Array): [number, Uint8Array][] {
  const view = (m: Uint8Array) => new BigUint64Array(m.buffer, m.byteOffset, m.length / LANE);
  const a = view(guest.memory), b = view(memory);
  const runs: [number, Uint8Array][] = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    const start = i;
    while (i < a.length && a[i] !== b[i]) i++;
    runs.push([start * LANE, memory.subarray(start * LANE, i * LANE)]);
  }
  return runs;
}

const spell = (w: Word) => typeof w === 'bigint' ? String(w) : w;

export const IMAGE_LIMIT = 64 * 1024 * 1024;

export function frameBytes(site: Site): number {
  return LANE * (1 + site.keeps.length + site.sends.length);
}

export function checkFrames(bytes: number): void {
  if (bytes > AREA_PAGES * PAGE) throw new ImageError('frames', 'saved calls exceed the frame area');
}

export function encode(guest: Guest, s: State): Uint8Array {
  checkFrames(s.frames.reduce((n, f) => n + frameBytes(f.site), 0));
  const bytes = new TextEncoder().encode(JSON.stringify({
    format: FORMAT,
    program: guest.manifest.program,
    entry: s.entry,
    n: s.n,
    args: s.args.map(spell),
    frames: s.frames.map(f => [f.site.name, ...f.values.map(spell)]),
    globals: s.globals.map(spell),
    memory: changedMemory(guest, s.memory).map(([at, bytes]) => [at, base64(bytes)]),
  }));
  if (bytes.length > IMAGE_LIMIT) throw new ImageError('size', 'image exceeds the transfer limit');
  return bytes;
}

const list = (at: string, x: unknown): unknown[] => {
  if (!Array.isArray(x)) throw new ImageError(at, 'not a list');
  return x;
};
function words(at: string, x: unknown, types: readonly NumType[]): Word[] {
  const xs = list(at, x);
  if (xs.length !== types.length) throw new ImageError(at, `${xs.length} values, the program has ${types.length}`);
  return types.map((t, i) => {
    const v = xs[i];
    if (wordOf(t) === 'i32') {
      if (typeof v !== 'number' || (v | 0) !== v) throw new ImageError(`${at}[${i}]`, `not the 32 bits of an ${t}`);
      return v | 0;
    }
    if (typeof v !== 'string' || !/^-?\d{1,19}$/.test(v) || BigInt.asIntN(64, BigInt(v)) !== BigInt(v)) throw new ImageError(`${at}[${i}]`, `not the 64 bits of an ${t}`);
    return BigInt(v);
  });
}

/** Read an image of this guest. Throws an ImageError that names the first thing wrong. `limit` bounds its size. */
export function decode(guest: Guest, bytes: Uint8Array, limit = IMAGE_LIMIT): State {
  const { manifest } = guest;
  if (bytes.length > limit) throw new ImageError('size', `${bytes.length} bytes, at most ${limit} are read`);
  let x: Record<string, unknown>;
  try {
    x = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new ImageError('text', 'not JSON');
  }
  if (x === null || typeof x !== 'object') throw new ImageError('text', 'not an image');
  if (x.format !== FORMAT) throw new ImageError('format', `not ${FORMAT}`);
  if (x.program !== manifest.program) throw new ImageError('program', `another program (this one is ${manifest.program.slice(0, 12)})`);
  const entry = manifest.entries.find(e => e.name === x.entry);
  if (!entry) throw new ImageError('entry', 'not an export of the program');
  if (!Number.isSafeInteger(x.n) || (x.n as number) < 1) throw new ImageError('n', 'not the number of a request');

  const sites = new Map(manifest.sites.map(site => [site.name, site]));
  let retained = 0;
  const frames = list('frames', x.frames).map((f, i): Frame => {
    const [name, ...values] = list(`frames[${i}]`, f);
    const site = typeof name === 'string' && sites.get(name);
    if (!site) throw new ImageError(`frames[${i}]`, 'not a site of the program');
    checkFrames(retained += frameBytes(site));
    return { site, values: words(`frames[${i}] ${site.name}`, values, site.keeps.map(k => k.type)) };
  });
  if (!frames.length) throw new ImageError('frames', 'no unfinished call');
  let outer = `the entry ${entry.name}`, calls = entry.calls;
  frames.forEach(({ site }, i) => {
    const last = i === frames.length - 1;
    if (!calls.includes(site.fn)) throw new ImageError(`frames[${i}]`, `${site.name} cannot run inside ${outer}`);
    if (last !== (site.kind === 'request')) throw new ImageError(`frames[${i}]`, last ? `${site.name} waits for a call, and nothing is inside it` : `${site.name} waits for a reply, and something is inside it`);
    outer = site.name;
    calls = site.calls;
  });

  const memory = guest.memory.slice();
  for (const [i, run] of list('memory', x.memory).entries()) {
    const at = `memory[${i}]`;
    const [offset, text, ...more] = list(at, run);
    if (more.length || typeof offset !== 'number' || typeof text !== 'string' || offset % LANE || offset < 0) throw new ImageError(at, 'not an aligned offset and its bytes');
    let data: Uint8Array;
    try { data = unbase64(text); } catch { throw new ImageError(at, 'invalid base64'); }
    if (!data.length || data.length % LANE || offset + data.length > manifest.pages * PAGE) throw new ImageError(at, 'outside the memory');
    memory.set(data, offset);
  }
  const state: State = {
    entry: entry.name,
    n: x.n as number,
    args: words('args', x.args, frames[frames.length - 1].site.sends),
    frames,
    globals: words('globals', x.globals, manifest.globals.map(g => g.type)),
    memory,
  };
  const canonical = encode(guest, state);
  if (canonical.length !== bytes.length || canonical.some((byte, i) => byte !== bytes[i])) throw new ImageError('text', 'not written the way an image is');
  return state;
}
