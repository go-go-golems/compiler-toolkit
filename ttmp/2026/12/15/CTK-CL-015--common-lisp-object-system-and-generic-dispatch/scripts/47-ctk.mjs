// Only loads a file produced by the paired compiler in the same private
// temporary directory. Neither the V8 envelope nor the SBCL file is an
// interface for receiving untrusted code.
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync } from 'node:fs';
import { serialize, deserialize } from 'node:v8';
import { Session } from '@go-go-golems/ctk-common-lisp';
import { CompiledFile } from '../../../../../../apps/common-lisp/src/world/unit.ts';

const [, , source, path, policy, mode] = process.argv;
const s = new Session(), h = s.world.heap;
s.dispatch().policy(policy);
const cpu = mode === 'probe' ? () => 0 : () => {
  const { user, system } = process.cpuUsage();
  return user + system;
};
let gc = 0;
const compact = h.compact.bind(h);
h.compact = args => {
  const start = cpu();
  try { return compact(args); } finally { gc += cpu() - start; }
};
const io = createInterface({ input: process.stdin, terminal: false });
console.log('READY', process.versions.node);
for await (const request of io) {
  const [op, length, times] = request.split(' ');
  const n = Number(length), count = Number(times);
  const stats = s.describe(), before = stats.heap, oldGC = gc;
  let value = 0, size = 0, build = 0, hits = 0, misses = 0;
  const start = cpu();
  if (op === 'BUILD') {
    const file = s.compile(readFileSync(source, 'utf8'), '47-input.lisp');
    build = cpu() - start;
    writeFileSync(path, serialize([file.file, file.units, file.literals]));
    size = file.units.reduce((total, unit) => total +
      unit.program.bytecode.functions.reduce((sum, fn) => sum + fn.instructions.length, 0), 0);
  } else if (op === 'LOAD') {
    const [id, units, literals] = deserialize(readFileSync(path));
    s.load(new CompiledFile(id, units, literals));
  } else if (op === 'COLLECT') {
    h.collect();
  } else if (op !== 'PING') {
    const entry = s.world.intern(op);
    const args = [h.integer(BigInt(n))];
    for (let i = 0; i < count; i++) {
      const [word] = s.machine.call(entry, args);
      value += Number(h.integerValue(word));
    }
  }
  const elapsed = cpu() - start, after = h.describe(), data = s.describe();
  if (data.native.linked || data.native.entries) throw Error('unexpected native attempt in bytecode benchmark');
  const bytes = 8 * (after.usedWords - before.usedWords + after.reclaimedWords - before.reclaimedWords);
  hits = data.dispatch.hits - stats.dispatch.hits;
  misses = data.dispatch.misses - stats.dispatch.misses;
  console.log(op, value, elapsed, bytes, after.collections - before.collections, gc - oldGC,
    8 * after.usedWords, data.instructions - stats.instructions, hits, misses, size, build);
}
s.close();
