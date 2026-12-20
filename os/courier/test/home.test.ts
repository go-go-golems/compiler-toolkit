// The home's rules, one at a time, and its journal: cut at every line, and written to a disk that fails.
// schedules.test.ts has them all at once.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs, { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Home, Refused } from '../src/index.ts';
import { pack } from '../src/wire.ts';
import { TEXT, image, putc } from './messages.ts';


/** a home whose process 'p' was run by alpha's worker `a`, has made request 1, and is parked for beta */
function parked(records: object[] = []) {
  const home = new Home({ journal: { append: r => void records.push(r), close() {} } }, records.slice());
  if (!records.length) {
    home.spawn({ process: 'p', program: TEXT, entry: 'main', node: 'alpha' });
    home.work('alpha', 'a');
    home.request('alpha', 'p', 1, 1, putc('x'));
    home.park('alpha', 'p', 1, image(2), 'beta');
  }
  return home;
}

test('only the present owner is heard, and each request is performed once', () => {
  const home = parked();
  const refused = (f: () => unknown, message: RegExp) => assert.throws(f, (e: Error) => e instanceof Refused && message.test(e.message) || assert.fail(String(e)));
  refused(() => home.request('alpha', 'p', 1, 2, putc('y')), /p is parked for beta in generation 1, not yours \(1 on alpha\)/);
  assert.equal(home.work('alpha', 'a2'), null);
  const job = home.work('beta', 'b')!;
  assert.deepEqual([job.generation, job.image], [2, image(2)]);
  assert.deepEqual(home.work('beta', 'b'), job, 'the worker that won hears it again');
  assert.equal(home.work('beta', 'c'), null);
  refused(() => home.request('alpha', 'p', 1, 2, putc('y')), /generation 2, not yours/);
  refused(() => home.request('alpha', 'p', 2, 2, putc('y')), /running on beta/);
  assert.throws(() => home.request('beta', 'p', 2, 3, putc('y')), /request 3 of p is not its next one, 2/);
  refused(() => home.offer('alpha', 'p', 'alpha'), /p is running on beta/);
  for (let k = 0; k < 2; k++) assert.deepEqual(home.request('beta', 'p', 2, 2, putc('y')), { answer: { results: [], print: 'y' } });
  assert.throws(() => home.request('beta', 'p', 2, 2, putc('z')), /request 2 of p was os.putc, and is now os.putc or has other arguments/);
  assert.throws(() => home.request('beta', 'p', 2, 1, putc('x')), /request 1 of p is not its next one, 3/);
  assert.throws(() => home.park('beta', 'p', 2, image(5), 'alpha'), /the image waits for request 5, and p has made 2/);
  assert.throws(() => home.park('beta', 'p', 2, image(3, 'other'), 'alpha'), /the image is of another program/);
  home.park('alpha', 'p', 1, image(2), 'gamma'); // a late repetition of the first hand-off
  assert.deepEqual([home.describe()[0].state, home.describe()[0].node], ['running', 'beta']);
  for (let k = 0; k < 2; k++) home.finish('beta', 'p', 2, [0]);
  assert.deepEqual(home.describe().map(p => [p.state, p.output, p.results]), [['done', 'xy', [0]]]);
});

test('a process nobody was admitted to can be taken back, and then its destination cannot have it', () => {
  const home = parked();
  home.offer('alpha', 'p', 'alpha');
  assert.equal(home.work('beta', 'b'), null);
  assert.equal(home.work('alpha', 'a2')!.generation, 2);
});

test('a recovered process hears the answers given since its last image, also when that was saved while running', () => {
  const home = parked();
  home.work('beta', 'b');
  for (const n of [2, 3, 4]) home.request('beta', 'p', 2, n, putc(String(n)));
  home.save('beta', 'p', 2, image(4));
  home.request('beta', 'p', 2, 5, putc('5'));
  home.recover('p', 'alpha');
  assert.throws(() => home.request('beta', 'p', 2, 6, putc('!')), Refused);
  assert.throws(() => home.park('beta', 'p', 2, image(6), 'beta'), Refused);
  const { generation, image: from } = home.work('alpha', 'a2')!;
  assert.deepEqual(from, image(4));
  assert.throws(() => home.request('alpha', 'p', generation, 3, putc('3')), /not its next one/, 'older than the image: forgotten');
  for (const n of [4, 5, 6]) home.request('alpha', 'p', generation, n, putc(String(n)));
  assert.equal(home.describe()[0].output, 'x23456');
  home.park('alpha', 'p', generation, image(7), 'beta');
  assert.equal(home.describe()[0].state, 'parked', 'saving did not count as leaving');
});

test('a process on its way to a node that has gone is found when asked again', () => {
  const home = new Home({ place: (_, n) => n === 1 ? 'beta' : undefined });
  home.spawn({ process: 'p', program: TEXT, entry: 'main', node: 'alpha' });
  home.work('alpha', 'a');
  assert.equal(home.request('alpha', 'p', 1, 1, putc('x')).move, 'beta');
  assert.deepEqual(home.relocate(['alpha']), [], 'beta goes, and alpha still has the process');
  home.park('alpha', 'p', 1, image(1), 'beta');
  assert.deepEqual(home.relocate([]), []);
  assert.deepEqual(home.relocate(['alpha']), ['p']);
  assert.equal(home.work('alpha', 'a')!.generation, 2);
  assert.deepEqual(home.relocate(['gamma']), ['p'], 'a running one is recovered');
  assert.equal(home.work('gamma', 'c')!.generation, 3);
});

test('a record is written whole, and a journal that fails takes no more', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-courier-'));
  const { writeSync, fsyncSync } = fs;
  const patched = (patch: Partial<typeof fs>, body: () => void) => {
    Object.assign(fs, patch);
    syncBuiltinESMExports();
    try {
      body();
    } finally {
      Object.assign(fs, { writeSync, fsyncSync });
      syncBuiltinESMExports();
    }
  };
  try {
    const path = join(dir, 'journal'), home = Home.open(path);
    home.spawn({ process: 'p', program: TEXT, entry: 'main', node: 'alpha' });
    home.work('alpha', 'a');
    // the system takes seven bytes at a time
    patched({ writeSync: ((fd: number, data: Buffer, from: number, length: number, at: number) => writeSync(fd, data, from, Math.min(7, length), at)) as never }, () =>
      home.request('alpha', 'p', 1, 1, putc('x')));
    const says = () => { const again = Home.open(path); again.close(); return again.describe()[0].output; };
    assert.equal(says(), 'x');
    for (const patch of [{ fsyncSync: () => { throw new Error('EIO'); } }, { writeSync: (() => 0) as never }]) {
      const h = Home.open(path);
      patched(patch, () => assert.throws(() => h.request('alpha', 'p', 1, 2, putc('y')), /EIO|no more bytes/));
      assert.equal(h.describe()[0].output, 'x', 'what was not recorded did not happen');
      assert.throws(() => h.request('alpha', 'p', 1, 2, putc('y')), /takes no more records/);
      h.close();
      writeFileSync(path, readFileSync(path, 'utf8').split('\n').slice(0, 3).join('\n') + '\n');
    }
    home.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('whatever line a journal ends in, the home that opens it says what the last whole line says', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-courier-'));
  try {
    const path = join(dir, 'journal');
    const home = Home.open(path);
    const states = [pack(home.describe())];
    const did = (f: () => unknown) => { f(); states.push(pack(home.describe())); };
    did(() => home.spawn({ process: 'p', program: TEXT, entry: 'main', args: [1n, NaN, -0, 2.5], node: 'alpha' }));
    did(() => home.work('alpha', 'a'));
    did(() => home.request('alpha', 'p', 1, 1, putc('x')));
    did(() => home.park('alpha', 'p', 1, image(2), 'beta'));
    did(() => home.offer('alpha', 'p', 'gamma'));
    did(() => home.work('gamma', 'c'));
    did(() => home.save('gamma', 'p', 2, image(2)));
    did(() => home.recover('p', 'alpha'));
    did(() => home.work('alpha', 'a2'));
    did(() => home.request('alpha', 'p', 3, 2, putc('é')));
    did(() => home.finish('alpha', 'p', 3, [7n]));
    home.close();
    const bytes = readFileSync(path);
    const ends = [0, ...[...bytes].flatMap((b, i) => b === 10 ? [i + 1] : [])];
    assert.equal(ends.length, states.length);
    for (let cut = 0; cut <= bytes.length; cut++) {
      const whole = ends.filter(e => e <= cut).length - 1;
      if (cut !== ends[whole] && cut !== ends[whole] + 1 && cut !== (ends[whole + 1] ?? 0) - 1) continue;
      writeFileSync(path, bytes.subarray(0, cut));
      const again = Home.open(path);
      assert.equal(pack(again.describe()), states[whole], `cut at ${cut}`);
      if (!whole) again.spawn({ process: 'q', program: TEXT, entry: 'main', node: 'alpha' });
      again.close();
      if (!whole) assert.equal(Home.open(path).describe().length, 1, 'it goes on after the cut');
    }
    writeFileSync(path, bytes);
    const job = (Home.open(path) as unknown as { processes: Map<string, { args: unknown[] }> }).processes.get('p')!;
    assert.deepEqual(job.args, [1n, NaN, -0, 2.5]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
