// layout.ts — what is where in memory. The generated code and the engine around it both go by this file.
//
//   64        the texts of the tables: a length and UTF-8 bytes. Equal texts are stored once, so two texts are equal
//             if their addresses are
//             the columns the query reads: 8 bytes for a number, 4 for a text (its address) or a boolean. A column
//             starts with a NULL, and row 1 is the first row, so that "no row" is row 0 and reads as NULL
//             the texts in the query
//   header    what the program knows while it runs: the words of H, then a few for each list, group and seat
//   heap      grows upwards: rows written down, groups, the ledger, calls and their answers, new texts
//
// NULL is NaN for a number, address 0 for a text, and -1 for a boolean. A record never moves and is never freed, and
// one that is made later has a higher address. So the lines of a ledger are in the order of their addresses.
//
// Between two calls of `step` nothing is anywhere else, neither on a stack nor in a global. The bytes from the header
// to the end of the heap are the paused query.
import type { SqlType } from './model.ts';
import type { RowType } from './rows.ts';

export const TEXTS = 64;

/** A hash table: records linked in the order they were made, and an array of buckets. */
export const TABLE = { first: 0, last: 4, count: 8, heads: 12, mask: 16, end: 24 } as const;
/** What a record of a hash table starts with: the next in its bucket, its hash, the next that was made. */
export const ENTRY = { next: 0, hash: 4, after: 8, end: 12 } as const;

/** The words at the start of the header, as byte offsets. */
export const H = {
  /** what stopped the program for good, if anything: ERRORS */
  error: 0,
  /** the first free byte of the heap */
  heap: 4,
  /** which step of main runs, and the row it is at */
  step: 8,
  at: 12,
  /** lines that can go on: a queue */
  ready: 16,
  readyEnd: 20,
  /** the ledger of the loop that runs, and how many of its lines are not done */
  ledger: 24,
  open: 28,
  /** the loop needs no more rows */
  full: 32,
  /** something changed that can make a row certain */
  check: 36,
  /** texts made while the query runs, linked, the latest first */
  texts: 40,
  /** calls to be made: a queue */
  ask: 44,
  askEnd: 48,
  /** calls that wait to be made or for their answer */
  unanswered: 52,
  /** set by the engine: how many of those there may be before no more rows are read */
  window: 56,
  /** set by the engine at any time: how many rows may ask although it is not certain that they are needed */
  ahead: 60,
  /** counted for the reader: rows read by loops, questions that were answered before, rows that went on after waiting */
  rows: 64,
  reused: 68,
  resumed: 72,
  /** rows of this loop that are out */
  out: 76,
  /** all calls: a TABLE */
  calls: 80,
  /** the most that `ahead` has been in this loop: seats that were given once are not taken back */
  most: 104,
  /** rows that have passed and wait until it is certain that they are among the first */
  passed: 108,
  end: 112,
} as const;
export const ERRORS = ['', 'an INTEGER result is outside ±(2^53 - 1)', 'there is no more memory'];

/** The words of a list. `starts`, `rows` and `mask` are its index: the rows of each bucket, side by side. */
export const LIST = { first: 0, last: 4, count: 8, starts: 12, rows: 16, mask: 20, end: 24 } as const;
/** What a row of a list starts with. */
export const AFTER = 0, ROW = 4;

/** What a line of a ledger starts with: the next line, STATE, the next in the queue it stands in, its last call. */
export const LINE = { after: 0, state: 4, link: 8, call: 12, end: 16 } as const;
/** A line's state: the function it goes on with, how many turns it had, and flags. */
export const SITE = 0xfff, TURN = 0x1000, TURNS = 0xf000, WAITS = 0x10000, DONE = 0x20000, KEPT = 0x40000, PASSED = 0x80000;
/** Two flags for each kind of seat without a key: the row holds one, the row has used it up. */
export const holds = (i: number) => 0x100000 << (2 * i), took = (i: number) => 0x200000 << (2 * i);
export const KINDS = 6;

/** Seats: used up, held, the queue of lines that stand for one, and a link in the list of SEATS with one to give. */
export const SEAT = { taken: 0, live: 4, queue: 8, queueEnd: 12, next: 16, listed: 20, end: 24 } as const;

/** A call of a slow function. An ENTRY, so that the same call is found again. `first` and `last`: lines that wait. */
export const CALL = { fn: 12, state: 16, first: 20, last: 24, link: 28, value: 32, args: 40 } as const;
export const NEW = 0, QUEUED = 1, ASKED = 2, ANSWERED = 3;

/** What `step` returns. */
export const FINISHED = 0, MORE = 1, WAITING = 2;

export const isNumber = (t: RowType) => t === 'integer' || t === 'real';
export const sizeOf = (t: RowType) => (isNumber(t) ? 8 : 4);

export interface Fields {
  readonly at: readonly number[];
  readonly size: number;
}
/** Where the fields of a record are, from `start` on. Doubles are aligned, and a word fills the gap before them. */
export function record(types: readonly RowType[], start: number): Fields {
  const at: number[] = [], words = types.flatMap((t, i) => (sizeOf(t) === 4 ? [i] : []));
  let end = start;
  if (end % 8 && words.length < types.length) {
    if (words.length) at[words.shift()!] = end;
    end += 4;
  }
  types.forEach((t, i) => { if (sizeOf(t) === 8) { at[i] = end; end += 8; } });
  for (const i of words) { at[i] = end; end += 4; }
  return { at, size: (end + 7) & ~7 };
}

/** A column of a table as it lies in memory, with the NULL in front. */
export interface ColumnData {
  readonly type: SqlType;
  readonly data: Float64Array | Int32Array;
}
/** Tables, ready to be copied into memory. */
export interface Storage {
  readonly texts: Uint8Array;
  readonly textAt: ReadonlyMap<string, number>;
  /** by `table.column` */
  readonly columns: ReadonlyMap<string, ColumnData>;
}
/** Where one query finds what it reads. */
export interface Placement {
  readonly columns: ReadonlyMap<string, number>;
  /** the addresses of the texts in the query */
  readonly literals: ReadonlyMap<string, number>;
  readonly header: number;
}
export const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

export function place(storage: Storage, columns: Iterable<string>, texts: Iterable<string>): Placement {
  const columnAt = new Map<string, number>(), literals = new Map<string, number>();
  let end = TEXTS;
  const reserve = (bytes: number) => { const at = end; end = (end + bytes + 7) & ~7; return at; };
  reserve(storage.texts.length);
  for (const name of new Set(columns)) columnAt.set(name, reserve(storage.columns.get(name)!.data.byteLength));
  for (const text of new Set(texts)) literals.set(text, storage.textAt.get(text) ?? reserve(4 + encode(text).length));
  return { columns: columnAt, literals, header: end };
}
