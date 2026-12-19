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
    if (mode === 'entry' || mode === 'stack') {
      const code = native(nativeWindow);
      // One 64 KiB page, the published PERF-07 and PERF-10 reference policy.
      if (mode === 'stack') code.stack(65536 / BigInt64Array.BYTES_PER_ELEMENT);
      session.use(onEntry(code).when(eligible));
    }
    else if (mode === 'group') session.use(onInstall(native(nativeWindow)).when(e => e.file === 'impact.lisp')
      .groupBy(e => e.file));
    else assert.equal(mode,'vm');
  });
}

export async function service(mode, trial, start = open) {
  const s = start(readFileSync('impact.core'),mode);
  try {
    const w = s.world, show = printer(w);
    let cached;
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
      assert(['REPORT','FULL','SWEEP','PING'].includes(name));
      const answer = name === 'PING' ? cached :
        show.print(s.start(name==='SWEEP' ? w.nil : w.heap.integer(BigInt(id)),name === 'FULL' ? w.t : w.nil)[0]);
      if (name === 'SWEEP') cached = answer;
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
