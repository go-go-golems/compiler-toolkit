import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { native, Session } from '@go-go-golems/ctk-common-lisp';
import { sqlite, sqliteSource } from '@go-go-golems/ctk-common-lisp/node-sqlite';

const [mode, source, trial] = process.argv.slice(2);
const cpu = () => {
  if (trial !== 'measure') return 0;
  const { user, system } = process.cpuUsage();
  return user + system;
};
const s = new Session(), { world } = s, { heap } = world;
const platform = s.platform(), samples = [];
try {
  if (mode === 'native') s.use(native(nativeWindow));
  sqlite(source).get('module').install(s);
  platform.install(world.intern('SAMPLE-LEASES'), 0, () => {
    const { openHandles, activeCalls, retainedCallbacks } = platform.describe();
    // Exclude the observer's own host call.
    samples.push([openHandles,activeCalls-1,retainedCallbacks]);
    return [world.nil];
  });
  console.log('PACKET BOUND', process.version);
  let work;
  for await (const line of createInterface({ input: process.stdin })) {
    if (line === 'LOAD') {
      const start = cpu();
      s.evaluate(sqliteSource,'sqlite.lisp');
      s.evaluate(readFileSync('39h-workload.lisp','utf8'),'39h-workload.lisp');
      work = world.package('COMMON-LISP-USER').find('SQLITE-WORK');
      console.log('PACKET READY', cpu()-start);
      continue;
    }
    const [tx,reps,audit] = line.split(' ').map(Number);
    if (tx < 0) break;
    const before = s.describe();
    samples.length = 0;
    const start = cpu();
    const packet = s.call(work, tx ? world.t : world.nil,
      heap.integer(BigInt(reps)), audit ? world.t : world.nil);
    const elapsed = cpu()-start;
    const totals = packet.map(word => String(heap.integerValue(word)));
    const after = s.describe();
    platform.assertIdle();
    if (platform.describe().retainedCallbacks) throw Error('callback remained live after SQLite');
    console.log('PACKET RUN', ...totals, JSON.stringify({
      cpu_us:elapsed, samples,
      allocations:after.heap.allocations-before.heap.allocations,
      collections:after.heap.collections-before.heap.collections,
      used_words:after.heap.usedWords,
      native_invocations:after.native.invocations-before.native.invocations,
      live_native_bytes:after.native.liveBytes,
      linked:after.native.linked,
      linked_bytes:after.native.bytes,
      instructions:after.instructions-before.instructions,
      programs:after.programs,
    }));
  }
  heap.verify();
} finally {
  s.close();
}
