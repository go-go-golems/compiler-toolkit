// The store of a run, looked at from outside: everything that has to hold for its memory after each answer (Section 11 of the
// guide in CTK-PROLOG-003).
import assert from 'node:assert/strict';
import type { Compiled, Engine } from '../src/index.ts';
import { IMM } from '../src/cells.ts';
import { PROC, READER, REC, STORE } from '../src/store.ts';

export interface Contents {
  /** clauses of all predicates that are not removed */
  clauses: number;
  /** removed ones that wait for a call */
  waiting: number;
  readers: number;
  /** bytes of all used blocks */
  used: number;
}
/** Read the store, and throw if something in it is wrong. `others`: the used blocks that are no clauses. */
export function contents({ at, symbols }: Compiled, engine: Engine, others: ReadonlySet<number> = new Set()): Contents {
  assert(at.readers > at.store, 'the program has no store');
  const dv = engine.memory(), word = (a: number) => dv.getInt32(a, true), long = (a: number) => dv.getBigUint64(a, true), NEVER = 2n ** 64n - 1n;
  const now = long(at.store + STORE.now), out: Contents = { clauses: 0, waiting: 0, readers: 0, used: 0 };
  // The blocks stand side by side, and no two free ones do.
  const free = new Set<number>(), records = new Set<number>(), end = at.readers - 8;
  let left = 0;
  for (let x = at.store + STORE.blocks, before = false; x < end;) {
    const size = word(x) & ~1, used = (word(x) & 1) === 1;
    assert(size >= 16 && size % 8 === 0 && x + size <= end, `a block of ${size} bytes at ${x}`);
    assert.equal(word(x + REC.left), left, `the block to the left of ${x}`);
    assert(used || !before, `two free blocks side by side at ${x}`);
    (used ? records : free).add(x);
    if (used) out.used += size;
    before = !used; left = x; x += size;
  }
  assert.equal(word(end), 1);
  assert.equal(word(end + REC.left), left);
  // Each free block is in the list of its size.
  const listed = new Set<number>();
  for (let k = 0; k < 32; k++) {
    const first = word(at.store + STORE.lists + 4 * k);
    assert.equal(word(at.store + STORE.classes) >>> k & 1, first ? 1 : 0, `the bit of class ${k}`);
    for (let x = first, prev = 0; x; prev = x, x = word(x + REC.next)) { assert.equal(31 - Math.clz32(word(x)), k); assert.equal(word(x + REC.prev), prev); assert(free.has(x) && !listed.has(x)); listed.add(x); }
  }
  assert.equal(listed.size, free.size, 'free blocks in the lists');
  // The readers, from old to new, and what waits for them.
  const newest = new Map<number, number>(), waits = new Set<number>(), top = word(at.store + STORE.readers), depth = new Map<number, number>([[0, 0]]);
  for (let r = at.readers, noted = 0n, choice = at.choice; r < top; r += READER.size, out.readers++) {
    const proc = word(r + READER.proc), before = word(r + READER.before);
    assert(long(r) >= noted && long(r) <= now, 'the readers are in the order of time');
    assert(word(r + READER.choice) > choice && word(r + READER.choice) < at.log, 'and so are their choice points');
    noted = long(r); choice = word(r + READER.choice);
    assert.equal(before, newest.get(proc) ?? 0);
    depth.set(r, word(r + READER.depth));
    assert.equal(word(r + READER.depth), depth.get(before)! + 1);
    newest.set(proc, r);
    for (let x = word(r + READER.waiting); x; x = word(x + REC.wait)) {
      assert(records.has(x) && !waits.has(x), 'a clause that waits');
      waits.add(x);
      assert.equal(word(x + REC.proc), proc);
      assert(long(x + REC.born) <= long(r) && long(r) < long(x + REC.died), 'the reader can read what waits for it');
      assert(!before || long(before) < long(x + REC.born), 'and no older one can');
    }
  }
  // The clauses of each predicate, and that each leads to nothing outside of itself. A program that has only tables may know no names.
  const found = new Set<number>(), names = at.store > at.procs ? symbols.names.length : 0;
  for (let n = 0; n < names; n++) {
    const proc = at.procs + PROC.size * n, name = `${symbols.names[n].name}/${symbols.names[n].arity}`;
    assert.equal(word(proc + PROC.reader), newest.get(proc) ?? 0, `the newest reader of ${name}`);
    let x = word(proc + PROC.last), first = 0;
    for (let next = 0; x; next = x, x = word(x + REC.prev)) {
      assert(records.has(x) && !found.has(x), `a clause of ${name}`);
      found.add(x);
      assert.equal(word(x + REC.next), next);
      assert.equal(word(x + REC.proc), proc);
      const born = long(x + REC.born), died = long(x + REC.died), bytes = word(x + REC.bytes);
      assert(born <= now && (died === NEVER ? !waits.has(x) : born < died && died <= now && waits.has(x)), `a clause of ${name} that was removed waits for a call`);
      if (died === NEVER) { first = x; out.clauses++; } else out.waiting++;
      for (let a = x + REC.copy; a < x + REC.copy + bytes; a += 4) { const v = word(a); assert((v & 3) === IMM || v >= x + REC.copy && v < x + REC.copy + bytes, `a clause of ${name} leads out of itself`); }
    }
    assert.equal(word(proc + PROC.first), first, `the first clause of ${name}`);
    if (first) assert.equal(word(proc + PROC.kind), 1);
  }
  for (const x of others) assert(records.has(x) && !found.has(x), 'a used block that is no clause');
  assert.equal(found.size + others.size, records.size, 'every used block is a clause of a predicate, or belongs to a table');
  return out;
}
