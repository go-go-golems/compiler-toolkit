// Shared CL-016 and CL-022 paired worker. The producer and consumer live
// in one private experiment. The CL-017 transfer format supersedes the
// pre-CL-017 V8 snapshot used by the original published experiment.
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { CompiledFile, Session, native, onEntry } from '@go-go-golems/ctk-common-lisp';

const [, , source, artifact, engine, mode] = process.argv;
const timed = mode !== 'check', profile = mode === 'profile';
const s = new Session(), h = s.world.heap;
if (engine !== 'vm') {
  const plan = engine === 'baseline' || engine === 'helper-baseline' ? mid.baseline : mid.standard;
  const target = native(nativeWindow).plan(plan);
  if (engine === 'stack') target.stack(65536 / BigInt64Array.BYTES_PER_ELEMENT);
  if (engine === 'general') target.specialize(() => false);
  if (engine === 'calls') target.specialize(c => c.kind === 'call');
  if (engine === 'ordinary') target.specialize(c => c.kind !== 'loop');
  // Keep the published CL-016/022 controls explicit as the default plan evolves.
  if (['combined', 'entry', 'baseline'].includes(engine)) target.specialize(c => c.kind !== 'loop' || !c.helpers);
  s.use(engine === 'entry' || engine === 'helper-entry' ? onEntry(target).when(e => e.id !== 0) : target);
}
const cpu = !timed ? () => 0 : () => {
  const { user, system } = process.cpuUsage();
  return user + system;
};
let gc = 0;
const compact = h.compact.bind(h);
h.compact = args => {
  const start = cpu();
  try { return compact(args); } finally { gc += cpu() - start; }
};
function command(op, n, count) {
  if (op === 'BUILD') {
    const file = s.compile(readFileSync(source, 'utf8'), basename(source));
    writeFileSync(artifact, file.encode());
    return 0;
  }
  if (op === 'LOAD') {
    s.load(CompiledFile.decode(readFileSync(artifact)));
    return 0;
  }
  if (op === 'COLLECT') { h.collect(); return 0; }
  if (op === 'PING') return 0;
  let value = 0;
  const entry = s.world.intern(op);
  const args = [h.integer(BigInt(n))];
  for (let i = 0; i < count; i++) {
    const [word] = s.machine.call(entry, args);
    value += Number(h.integerValue(word));
  }
  if (!Number.isSafeInteger(value)) throw Error('inexact benchmark total');
  return value;
}
const io = createInterface({ input: process.stdin, terminal: false });
console.log('READY', process.versions.node);
try {
  for await (const request of io) {
    const [op, length, times] = request.split(' ');
    const before = s.describe(), oldGC = gc;
    const work = () => command(op, Number(length), Number(times));
    const stages = {};
    const instrument = {
      after(e) {
        const key = e.kind === 'stage' ? 'stage/' + e.name : e.kind + '/' + (e.slot ?? e.name);
        const value = stages[key] ??= { total: 0, self: 0, runs: 0, changes: 0 };
        value.total += e.ms; value.self += e.self; value.runs++;
        if (e.changed) value.changes++;
      },
    };
    const start = cpu();
    const checksum = profile ? tk.instrument(instrument, work) : work();
    const elapsed = cpu() - start, after = s.describe();
    const delta = (a, b) => Object.fromEntries(Object.entries(a).filter(([,v]) => typeof v === 'number')
      .map(([k,v]) => [k,v-(b[k] ?? 0)]));
    const heap = delta(after.heap, before.heap);
    const counters = delta(after.native, before.native);
    const requests = delta(after.native.requests, before.native.requests);
    console.log(JSON.stringify({
      op, checksum, cpu_us: elapsed, gc_cpu_us: gc-oldGC, gc_count: heap.collections,
      allocated_bytes: 8*(heap.usedWords+heap.reclaimedWords), used_bytes: 8*after.heap.usedWords,
      instructions: after.instructions-before.instructions, host_calls: after.calls-before.calls,
      hits: after.dispatch.hits-before.dispatch.hits, misses: after.dispatch.misses-before.dispatch.misses,
      counters, requests, stages,
      // Diagnostic process observations only. Never sample them in a timed worker.
      memory: timed ? undefined : { ...process.memoryUsage(), peakKiB: process.resourceUsage().maxRSS,
        liveObjects: after.heap.objects, capacity: after.heap.capacityWords, code: after.native.liveBytes },
    }));
  }
} finally {
  s.close();
  const { linked, released, liveBytes } = s.describe().native;
  if (linked !== released || liveBytes) throw Error('retained native mappings');
}
