// journal.ts — what a home decided, one line each, on the disk before anyone hears of it.
import { closeSync, existsSync, fsyncSync, ftruncateSync, openSync, readFileSync, writeSync } from 'node:fs';
import { pack, unpack } from './wire.ts';

export interface Journal {
  /** returns when the record cannot be lost any more */
  append(record: object): void;
  close(): void;
}

/** Open a journal, or start one. A last line without its end was never answered: it is cut off. */
export function openJournal(path: string): { records: any[]; journal: Journal } {
  const old = existsSync(path) ? readFileSync(path) : Buffer.alloc(0);
  const end = old.lastIndexOf(10) + 1;
  const records = old.subarray(0, end).toString('utf8').split('\n').filter(line => line).map(unpack);
  const fd = openSync(path, existsSync(path) ? 'r+' : 'w+');
  ftruncateSync(fd, end);
  let at = end;
  return {
    records,
    journal: {
      append(record) {
        at += writeSync(fd, Buffer.from(`${pack(record)}\n`), 0, undefined, at);
        fsyncSync(fd);
      },
      close: () => closeSync(fd),
    },
  };
}
