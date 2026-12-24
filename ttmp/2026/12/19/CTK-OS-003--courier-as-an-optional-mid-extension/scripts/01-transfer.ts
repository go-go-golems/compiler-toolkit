// Run through the ticket gate. Each leg has a fresh local SQLite home.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { gzipSync, gunzipSync } from 'node:zlib';
import { Home, attach, identity, planStops } from '@go-go-golems/ctk-courier';
import { openStore } from '../../../../../../os/courier/src/store.ts';
import { pack, unpack } from '../../../../../../os/courier/src/wire.ts';
import { wat } from '../../../../../../os/courier/examples/programs.ts';

const [, , work, revision] = process.argv;
const files = { '/home/ada/log.txt': new Uint8Array(readFileSync('examples/log.txt')) };
const plan = planStops(await wat('wc.wat'));
const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const output = '........\n12 244\n';
const name = 'wc';
const summary = (home: Home) => home.describe()[0];

async function step(home: Home, node: string, worker: string, killAfterRead = false) {
  const child = spawn(process.execPath, ['--conditions=ctk-source', 'src/cli.ts', 'node', '--engine', 'native'],
    { stdio: ['pipe', 'pipe', 'inherit'] });
  const done = once(child, 'exit');
  child.stdin.on('error', () => {});
  let ended = false;
  const replies = new Writable({
    write(chunk, _, sent) {
      if (!ended) {
        const p = summary(home);
        if (killAfterRead && p.n === 4) {
          // The store has committed. Discard this reply and stop the worker.
          ended = true;
          child.kill('SIGKILL');
        } else if (p.state === 'done' || (p.state === 'parked' && p.node !== node)) {
          ended = true;
          child.stdin.end(chunk);
        } else child.stdin.write(chunk);
      }
      sent();
    },
  });
  attach(home, { node, worker }, child.stdout, replies);
  const [status, signal] = await done;
  if (killAfterRead) assert.equal(signal, 'SIGKILL');
  else assert.equal(status, 0);
  assert.equal(summary(home).trap, null);
}

if (process.arch === 'x64') {
  const payload = [];
  for (const mode of ['move', 'restart']) {
    const db = join(work, mode + '.db');
    const home = Home.open(db, { files, place: (_, n) => n === 3 ? 'bling' : undefined });
    home.spawn({ process: name, node: 'uu', program: plan.text, entry: '_start' });
    await step(home, 'uu', 'sender');
    const p = summary(home);
    assert.deepEqual([p.state, p.node, p.n, p.generation], ['parked', 'bling', 3, 1]);
    const image = home.history(name).image!;
    const header = { mode, revision, arch: process.arch, incarnation: p.incarnation, program: identity(plan.text),
      image: digest(image), bytes: image.length, generation: p.generation, request: p.n, offer: p.revision };
    console.log('CAPTURE', JSON.stringify(header));
    home.close();
    const { records, store } = openStore(db);
    store.close();
    payload.push({ header, records });
  }
  console.log('SIZE', JSON.stringify(plan.lower().values));
  console.log('COURIER_BUNDLE', gzipSync(pack(payload)).toString('base64'));
} else {
  assert.equal(process.arch, 'arm64');
  const raw = readFileSync(new URL('../sources/01-uu.txt', import.meta.url), 'utf8');
  const bundle = Buffer.from(raw.match(/COURIER_BUNDLE ([A-Za-z0-9+/=]+)/)![1], 'base64');
  const payload = unpack(gunzipSync(bundle).toString());
  assert.deepEqual(payload.map(x => x.header.mode), ['move', 'restart']);
  for (const { header, records } of payload) {
    assert.equal(header.revision, revision);
    assert.equal(header.arch, 'x64');
    assert.equal(header.program, identity(plan.text));
    const db = join(work, header.mode + '.db');
    const { store } = openStore(db);
    for (const record of records) store.append(record);
    store.close();
    let home = Home.open(db, { files });
    assert.equal(summary(home).incarnation, header.incarnation);
    assert.equal(digest(home.history(name).image!), header.image);
    const kill = header.mode === 'restart';
    await step(home, 'bling', 'receiver', kill);
    if (kill) {
      assert.equal(summary(home).n, 4);
      home.close();
      home = Home.open(db, { files });
      await step(home, 'bling', 'replacement');
    }
    const p = summary(home);
    assert.deepEqual([p.state, p.generation, p.n, p.output], ['done', kill ? 3 : 2, 27, output]);
    home.close();
    const saved = openStore(db);
    const events = saved.records as { t: string; n: number }[];
    assert.deepEqual(events.filter(r => r.t === 'perform').map(r => r.n), Array.from({ length: 27 }, (_, i) => i + 1));
    saved.store.close();
    console.log('RESTORE', JSON.stringify({ mode: header.mode, revision, arch: process.arch, image: header.image,
      incarnation: p.incarnation, generation: p.generation, requests: p.n, output: p.output }));
  }
}
