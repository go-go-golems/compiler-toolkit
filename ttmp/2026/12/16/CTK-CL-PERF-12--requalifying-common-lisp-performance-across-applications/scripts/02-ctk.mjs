// One process owns a producer or a single restored service.
import { Session, native, onEntry, onInstall, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const output = (prefix, payload) => process.stdout.write(prefix + ' ' + JSON.stringify(payload) + '\n');

function compile(timed) {
  const src = new Session();
  try {
    const text = readFileSync('impact.lisp','ascii');
    const now = () => Number(process.hrtime.bigint());
    const t = timed && now();
    src.evaluate(text, 'impact.lisp');
    const u = timed && now();
    const image = src.image().entry('CL-USER','BUILD-REPORT').save();
    const v = timed && now();
    writeFileSync('impact.core', image);
    output('BUILD',{version:process.version,bytes:image.length,
      ...(timed && {evaluate_ns:u-t,save_ns:v-u})});
  } finally { src.close(); }
}

export function open(bytes,mode) {
  return restore(bytes, session => {
    const eligible = e => e.id !== 0 && e.file === 'impact.lisp';
    if (mode === 'entry') session.use(onEntry(native(nativeWindow)).when(eligible));
    else if (mode === 'group') session.use(onInstall(native(nativeWindow)).when(e => e.file === 'impact.lisp')
      .groupBy(e => e.file));
    else assert.equal(mode,'vm');
  });
}

export async function service(mode, trial, start = open) {
  const s = start(readFileSync('impact.core'),mode);
  try {
    const w = s.world, show = printer(w);
    const cache = [];
    output('READY',{version:process.version,linked:s.describe().native.linked});
    for await (const op of createInterface({input:process.stdin})) {
      if (op === 'END') break;
      if (op === 'STATS') {
        const {native, heap, programs, instructions, calls, maximumDepth, cells} = s.describe();
        const cpu = trial === 'check' ? undefined : process.cpuUsage();
        output('STATS',{native,heap,programs,instructions,calls,maximumDepth,cells,cpu,memory:process.memoryUsage()});
        continue;
      }
      const [name, id] = op.split(' ');
      const u = Number(id);
      assert(['REPORT','FULL','PING'].includes(name));
      const answer = name === 'PING' ? cache[u] :
        show.print(s.start(w.heap.integer(BigInt(u)),name === 'FULL' ? w.t : w.nil)[0]);
      if (name === 'REPORT') cache[u] = answer;
      assert.equal(typeof answer,'string');
      process.stdout.write(answer+'\n');
    }
  } finally {
    s.close();
    const {linked,released,liveBytes} = s.describe().native;
    output('END',{linked,released,liveBytes});
  }
}

if (import.meta.main) {
  const [mode,trial] = process.argv.slice(2);
  if (mode === 'build') compile(trial !== 'check');
  else await service(mode,trial);
}
