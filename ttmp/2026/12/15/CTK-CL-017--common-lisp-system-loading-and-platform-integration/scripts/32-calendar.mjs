// Independent oracle for the last second of each UTC month in a Gregorian cycle.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { World, printer } from '@go-go-golems/ctk-common-lisp';
import { Machine } from '../../../../../../apps/common-lisp/src/world/machine.ts';
import { Streams } from '../../../../../../apps/common-lisp/src/world/streams.ts';
import { Platform } from '../../../../../../apps/common-lisp/src/world/platform.ts';

const world = new World(), machine = new Machine(world), h = world.heap, show = printer(world);
new Platform(new Streams(world,machine));
const decode = world.cl('DECODE-UNIVERSAL-TIME'), encode = world.cl('ENCODE-UNIVERSAL-TIME');
try {
  for (const [n,d] of [[0n,1n],[5n,1n],[-11n,2n],[1n,60n]]) h.scope(keep => {
    const zone = keep(h.ratio(n,d)), spelling = show.print(zone);
    const data = execFileSync('sbcl', ['--noinform','--no-userinit','--no-sysinit','--disable-debugger','--script'], {
      encoding:'utf8', input:`(loop for year from 1900 below 2300 do
        (loop for month from 1 to 12
              for ut = (1- (encode-universal-time 0 0 0 1
                        (if (= month 12) 1 (1+ month))
                        (if (= month 12) (1+ year) year) 0))
              do (format t "~D~{ ~A~}~%" ut (multiple-value-list (decode-universal-time ut ${spelling})))))`
    });
    const rows = data.trim().split('\n');
    assert.equal(rows.length, 400*12);
    for (const row of rows) {
      const [ut,...expected] = row.split(' ');
      const time = h.integer(BigInt(ut));
      const parts = machine.call(decode,[time,zone]);
      assert.deepEqual(parts.map(x=>show.print(x)),expected, row);
      assert.deepEqual(machine.call(encode,[...parts.slice(0,6),zone]), [time], row);
    }
    console.log('UTC month ends 1900..2299, explicit zone', spelling, 'agree with SBCL and round-trip:',rows.length);
  });
  h.verify();
} finally { machine.close(); }
