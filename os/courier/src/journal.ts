// journal.ts — what a home decided, one line each, on the disk before anyone hears of it.
import { closeSync, existsSync, fsyncSync, ftruncateSync, openSync, readFileSync, writeSync } from 'node:fs';
import { pack, unpack } from './wire.ts';

export interface Journal {
  /** Returns when the record cannot be lost any more. After an error it takes no more records: what the disk has of the
   * last one is unknown until the journal is opened again. */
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
  let at = end, broken = false;
  return {
    records,
    journal: {
      append(record) {
        if (broken) throw new Error(`${path} could not be written before, and takes no more records`);
        broken = true;
        const line = Buffer.from(`${pack(record)}\n`);
        for (let done = 0; done < line.length;) {
          const n = writeSync(fd, line, done, line.length - done, at + done);
          if (!n) throw new Error(`${path} takes no more bytes`);
          done += n;
        }
        fsyncSync(fd);
        at += line.length;
        broken = false;
      },
      close: () => closeSync(fd),
    },
  };
}
