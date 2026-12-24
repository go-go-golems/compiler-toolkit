// One committed event contains the decision, effect and reply. A duplicate sequence
// number fences a stale writer. Never acknowledge an uncertain commit.
import { DatabaseSync } from 'node:sqlite';
import { pack, unpack } from './wire.ts';
import type { Decision } from './home.ts';

export interface Store {
  append(record: object): void;
  close(): void;
}

function read(db: DatabaseSync): Decision[] {
  return db.prepare('SELECT body FROM decisions ORDER BY seq').all().map(r => unpack(String(r.body)));
}

/** A detached view of a trusted Courier journal. Never admits a worker or recovers a process. */
export function readDecisions(path: string): Decision[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return read(db);
  } finally {
    db.close();
  }
}

export function openStore(path: string): { records: object[]; store: Store } {
  const db = new DatabaseSync(path);
  try {
    const mode = db.prepare('PRAGMA journal_mode = WAL').get()!.journal_mode;
    if (path !== ':memory:' && mode !== 'wal') throw new Error('Courier requires WAL');
    db.exec('PRAGMA synchronous = FULL');
    db.exec('CREATE TABLE IF NOT EXISTS decisions (seq INTEGER PRIMARY KEY, body TEXT NOT NULL) STRICT');
    const records = read(db);
    let seq = records.length;
    const insert = db.prepare('INSERT INTO decisions(seq, body) VALUES (?, ?)');
    return {
      records,
      store: {
        append(record) {
          if (insert.run(seq + 1, pack(record)).changes !== 1) throw new Error('decision was not recorded');
          seq++;
        },
        close: () => db.close(),
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
