import { DatabaseSync } from 'node:sqlite';
import { Process, decode, planStops, web } from '@go-go-golems/ctk-courier';
import { assemble } from '@go-go-golems/ctk-courier/examples';

const account = `(module
  (import "mail" "next" (func $next (result i32)))
  (func (export "sum") (result i32)
    call $next call $next i32.add))`;

export async function accountProgram() {
  return planStops(await assemble('account', account)).text;
}

/** One process and its inbox share a SQLite transaction boundary. */
export class Mailbox {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS guest (
        id INTEGER PRIMARY KEY CHECK(id=1), program TEXT NOT NULL,
        image BLOB, result INTEGER, CHECK((image IS NULL) <> (result IS NULL))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS mail (
        seq INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, amount INTEGER NOT NULL,
        consumed INTEGER UNIQUE
      ) STRICT;`);
  }
  start(program: string, entry: string) {
    const p = Process.start(planStops(program).lower(), web, entry);
    try {
      if (p.request?.op !== 'mail.next') throw Error('Expected mail.next');
      this.db.prepare('INSERT INTO guest VALUES (1, ?, ?, NULL)').run(program, p.freeze());
    } finally { p.close(); }
  }
  enqueue(id: string, amount: number) {
    if ((amount | 0) !== amount) throw Error('Expected an i32 payment');
    const inserted = this.db.prepare(
      'INSERT INTO mail(name,amount) VALUES (?,?) ON CONFLICT(name) DO NOTHING',
    ).run(id, amount).changes;
    if (!inserted && this.db.prepare('SELECT amount FROM mail WHERE name=?').get(id)!.amount !== amount)
      throw Error('Message ID already names another payment');
    return !!inserted;
  }
  inspect() {
    const guest = this.db.prepare('SELECT program,result,image FROM guest').get()!;
    const image = guest.image as Uint8Array | null;
    const mail = this.db.prepare('SELECT name,consumed FROM mail ORDER BY seq').all();
    return {
      waiting: image ? decode(planStops(String(guest.program)).lower(), image).n : null,
      imageBytes: image?.length ?? 0, result: guest.result,
      pending: mail.filter(r => r.consumed === null).map(r => r.name),
      consumed: mail.filter(r => r.consumed !== null).map(r => r.name),
    };
  }
  /** beforeCommit is a synchronous fault injection point. */
  advance(beforeCommit?: () => void) {
    this.db.exec('BEGIN IMMEDIATE');
    let p: Process | undefined;
    try {
      const guest = this.db.prepare('SELECT program,image FROM guest').get()!;
      const msg = this.db.prepare('SELECT seq,amount FROM mail WHERE consumed IS NULL ORDER BY seq LIMIT 1').get();
      if (guest.image && msg) {
        p = Process.thaw(planStops(String(guest.program)).lower(), web, guest.image as Uint8Array);
        if (p.request?.op !== 'mail.next') throw Error('Expected mail.next');
        const n = p.request.n;
        p.reply([Number(msg.amount)]);
        if (p.request && p.request.op !== 'mail.next') throw Error('Expected mail.next');
        const result = p.results?.[0] ?? null;
        const image = p.request ? p.freeze() : null;
        this.db.prepare('UPDATE guest SET image=?,result=? WHERE id=1').run(image, result);
        this.db.prepare('UPDATE mail SET consumed=? WHERE seq=?').run(n, msg.seq);
        beforeCommit?.();
      }
      this.db.exec('COMMIT');
      return !!(guest.image && msg);
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    } finally { p?.close(); }
  }
  close() { this.db.close(); }
}
